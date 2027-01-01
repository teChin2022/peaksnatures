-- ============================================================================
-- 092: a Commission wallet at ฿0 starts the clock, whoever moved it there.
--
-- WHY
-- Bookings now stop one full day after a Commission wallet reaches ฿0 or less
-- (GRACE_PERIOD_DAYS in src/lib/plan-expiry.ts). hosts.wallet_negative_since is
-- the clock for that, and only ran below zero: a wallet at exactly ฿0 had none.
-- charge_guest_ai_usage (086) never started it, and neither did an admin moving
-- a host with an empty wallet to Commission.
--
-- WHAT
--   * One trigger keeps the clock, on every change of wallet_balance or
--     plan_type: cleared above ฿0, started at ฿0 or less, left running while it
--     stays there, and started again when a host moves to Commission. It has the
--     last word over the CASE inside deduct_wallet_commission, adjust_wallet
--     (071), topup_wallet and refund_wallet_commission (046), so those four are
--     not written out again here.
--   * Commission hosts at ฿0 or less whose bookings have not stopped yet get a
--     fresh clock. Under the new rule an old one would stop them at once.
--
-- No column, policy or grant changes.
--
-- ORDER: apply this BEFORE deploying the code, on the SAME day: the fresh clock
-- starts when this runs. The other way round, hosts a few days below zero are
-- stopped with no warning. It is safe with the code that is live now.
--
-- WHO TO WARN FIRST (read-only, run it before deploying):
--   SELECT name, phone, plan_type,
--     CASE WHEN plan_type = 'commission' THEN 'one day after this migration runs'
--          WHEN today - last_day = 1 THEN 'the day after' ELSE 'as soon as the code is live' END AS bookings_stop,
--     CASE WHEN plan_type = 'commission' THEN 'wallet ' || wallet_balance ELSE 'free ended ' || last_day END AS why
--   FROM (SELECT *, (plan_free_expires_at AT TIME ZONE 'Asia/Bangkok')::date AS last_day,
--           (now() AT TIME ZONE 'Asia/Bangkok')::date AS today FROM public.hosts WHERE status = 'approved') h
--   WHERE (plan_type = 'free' AND today - last_day BETWEEN 1 AND 6)
--      OR (plan_type = 'commission' AND wallet_balance <= 0)
--   ORDER BY bookings_stop, name;
--
-- Rollback (deploy the old code first):
--   DROP TRIGGER trg_hosts_wallet_clock ON public.hosts;
--   DROP FUNCTION public.hosts_wallet_clock();
--   UPDATE public.hosts SET wallet_negative_since = NULL WHERE wallet_balance >= 0;
--
-- Checks: supabase/tests/092_one_day_wallet_stop.sql.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.hosts_wallet_clock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.wallet_balance > 0 THEN
    NEW.wallet_negative_since := NULL;
  ELSIF NEW.plan_type = 'commission' AND OLD.plan_type IS DISTINCT FROM 'commission' THEN
    -- Time at ฿0 on another plan cost them nothing, so it must not count here.
    NEW.wallet_negative_since := now();
  ELSE
    -- OLD, not NEW: a top-up to exactly ฿0 has just cleared it, and must not buy another day.
    NEW.wallet_negative_since := COALESCE(OLD.wallet_negative_since, now());
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.hosts_wallet_clock() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_hosts_wallet_clock ON public.hosts;
CREATE TRIGGER trg_hosts_wallet_clock
  BEFORE UPDATE OF wallet_balance, plan_type ON public.hosts
  FOR EACH ROW EXECUTE FUNCTION public.hosts_wallet_clock();

COMMENT ON COLUMN public.hosts.wallet_negative_since IS
  'When the wallet reached ฿0 or less; NULL above it. Kept by trg_hosts_wallet_clock (092). A Commission host''s bookings stop one full Bangkok day later (isHostBlocked).';

-- Admin credits before 071 could leave a clock on a wallet with money in it, and the
-- next time it emptied that host would have been stopped at once.
UPDATE public.hosts SET wallet_negative_since = NULL
WHERE wallet_balance > 0 AND wallet_negative_since IS NOT NULL;

-- Leaves alone only the hosts the old rule has already stopped: more than 7 full
-- days below zero, past their credit limit.
UPDATE public.hosts
SET wallet_negative_since = now()
WHERE plan_type = 'commission'
  AND wallet_balance <= 0
  AND NOT (
    wallet_balance < -wallet_credit_limit
    AND COALESCE(wallet_negative_since, now()) <= now() - interval '8 days'
  );
