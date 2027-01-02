-- Checks for migration 092 (the wallet clock starts at ฿0). Run the whole file in
-- the Supabase SQL editor AFTER applying 092. Nothing stays: every scenario uses a
-- real host and is rolled back inside its own block. The last statement returns one
-- row per check; every row should say PASS. pgTAP is owed (not set up yet).

SELECT set_config('check092.host', coalesce((SELECT id::text FROM public.hosts LIMIT 1), ''), false);

-- Puts the host on a plan with a balance and a clock, runs p_do as the service role
-- (%1$L is the host), records what the clock then says, and rolls back.
CREATE OR REPLACE FUNCTION pg_temp.try(p_name text, p_plan text, p_balance int, p_since timestamptz, p_do text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  h uuid := nullif(current_setting('check092.host'), '')::uuid;
  got text;
BEGIN
  BEGIN
    UPDATE public.hosts SET plan_type = p_plan, wallet_balance = p_balance WHERE id = h;
    -- On its own, so the trigger does not answer for it.
    UPDATE public.hosts SET wallet_negative_since = p_since WHERE id = h;
    SET LOCAL ROLE service_role;
    EXECUTE format(p_do, h);
    SELECT CASE WHEN wallet_negative_since IS NULL THEN 'none'
                WHEN wallet_negative_since = now() THEN 'started now'
                WHEN wallet_negative_since = p_since THEN 'kept'
                ELSE wallet_negative_since::text END || ' at ' || wallet_balance
      INTO got FROM public.hosts WHERE id = h;
    RAISE EXCEPTION 'probe-rollback:%', coalesce(got, 'null');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('check092.' || p_name, regexp_replace(SQLERRM, '^probe-rollback:', ''), false);
  END;
END $$;

SELECT pg_temp.try('charge_to_zero', 'commission', 50, NULL, $q$SELECT public.deduct_wallet_commission(%1$L, 50, 'check092')$q$);
SELECT pg_temp.try('charge_below', 'commission', 50, NULL, $q$SELECT public.deduct_wallet_commission(%1$L, 80, 'check092')$q$);
SELECT pg_temp.try('charge_above', 'commission', 50, NULL, $q$SELECT public.deduct_wallet_commission(%1$L, 49, 'check092')$q$);
SELECT pg_temp.try('charge_again', 'commission', 0, '2026-01-01', $q$SELECT public.deduct_wallet_commission(%1$L, 10, 'check092')$q$);
SELECT pg_temp.try('topup_to_zero', 'commission', -100, '2026-01-01', $q$SELECT public.topup_wallet(%1$L, 100)$q$);
SELECT pg_temp.try('topup_above', 'commission', -100, '2026-01-01', $q$SELECT public.topup_wallet(%1$L, 101)$q$);
SELECT pg_temp.try('refund_to_zero', 'commission', -100, '2026-01-01', $q$SELECT public.refund_wallet_commission(%1$L, 100, 'check092')$q$);
SELECT pg_temp.try('refund_above', 'commission', -100, '2026-01-01', $q$SELECT public.refund_wallet_commission(%1$L, 150, 'check092')$q$);
SELECT pg_temp.try('admin_to_zero', 'commission', 100, NULL, $q$SELECT public.adjust_wallet(%1$L, -100, 'check092', 'check092')$q$);
SELECT pg_temp.try('admin_above', 'commission', 0, '2026-01-01', $q$SELECT public.adjust_wallet(%1$L, 1, 'check092', 'check092')$q$);
SELECT pg_temp.try('ai_to_zero', 'commission', 5, NULL, $q$
  WITH u AS (INSERT INTO public.ai_usage_daily (host_id, day, replies, amount) VALUES (%1$L, '2099-01-01', 10, 9) RETURNING 1)
  SELECT count(*) FROM u; SELECT public.charge_guest_ai_usage(%1$L, '2099-01-01')$q$);
SELECT pg_temp.try('moved_to_commission', 'free', 0, '2026-01-01', $q$UPDATE public.hosts SET plan_type = 'commission' WHERE id = %1$L$q$);
SELECT pg_temp.try('moved_with_money', 'free', 400, NULL, $q$UPDATE public.hosts SET plan_type = 'commission' WHERE id = %1$L$q$);
-- Set Plan saved again on the same plan must not buy another day.
SELECT pg_temp.try('saved_again', 'commission', 0, '2026-01-01', $q$UPDATE public.hosts SET plan_type = 'commission' WHERE id = %1$L$q$);
SELECT pg_temp.try('other_column', 'commission', 0, '2026-01-01', $q$UPDATE public.hosts SET updated_by = 'check092' WHERE id = %1$L$q$);

SELECT name AS check,
       CASE WHEN current_setting('check092.' || name, true) = want THEN 'PASS'
            ELSE 'FAIL: wanted ' || want || ', got ' || coalesce(current_setting('check092.' || name, true), 'nothing') END AS result
FROM (VALUES
  ('charge_to_zero', 'started now at 0'),
  ('charge_below', 'started now at -30'),
  ('charge_above', 'none at 1'),
  ('charge_again', 'kept at -10'),
  ('topup_to_zero', 'kept at 0'),
  ('topup_above', 'none at 1'),
  ('refund_to_zero', 'kept at 0'),
  ('refund_above', 'none at 50'),
  ('admin_to_zero', 'started now at 0'),
  ('admin_above', 'none at 1'),
  ('ai_to_zero', 'started now at 0'),
  ('moved_to_commission', 'started now at 0'),
  ('moved_with_money', 'none at 400'),
  ('saved_again', 'kept at 0'),
  ('other_column', 'kept at 0')
) AS c(name, want)
UNION ALL
SELECT 'roles',
  CASE WHEN has_function_privilege('anon', 'public.hosts_wallet_clock()', 'EXECUTE')
         OR has_function_privilege('authenticated', 'public.hosts_wallet_clock()', 'EXECUTE')
       THEN 'FAIL: anon or authenticated can execute it' ELSE 'PASS' END
UNION ALL
SELECT 'every_wallet_has_its_clock',
  CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL: ' || count(*) || ' Commission hosts disagree with their balance' END
FROM public.hosts
WHERE plan_type = 'commission' AND (wallet_balance <= 0) IS DISTINCT FROM (wallet_negative_since IS NOT NULL);
