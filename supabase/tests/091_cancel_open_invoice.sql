-- Checks for migration 091 (cancel an unpaid invoice, replace an unpaid
-- renewal). Run the whole file in the Supabase SQL editor AFTER applying 091.
-- Nothing stays: every scenario uses a real host and is rolled back inside its
-- own block. The last statement returns one row per check; every row should say
-- PASS. pgTAP is owed (not set up yet).

SELECT set_config('check091.host', coalesce((SELECT id::text FROM public.hosts LIMIT 1), ''), false);
SELECT set_config('check091.before', (SELECT count(*) FROM public.invoices)::text, false);

-- Puts the host on a 12-month term for 2099 that has the given bill behind it,
-- runs p_do as the service role, records what p_read then says, and rolls back.
-- In both, %1$L is the host and %2$L the bill.
CREATE OR REPLACE FUNCTION pg_temp.try(p_name text, p_status text, p_paid_at timestamptz, p_do text, p_read text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  h uuid := nullif(current_setting('check091.host'), '')::uuid;
  bill uuid;
  got text;
BEGIN
  BEGIN
    SET LOCAL ROLE service_role;
    INSERT INTO public.invoices (host_id, amount, period_start, period_end, status, paid_at, due_date, term_months)
    VALUES (h, 9000, '2099-01-01', '2099-12-31', p_status, p_paid_at, '2099-01-01', 12) RETURNING id INTO bill;
    UPDATE public.hosts SET plan_type = 'fixed_rate', fixed_rate_term_months = 12,
      fixed_rate_term_started_at = '2099-01-01', fixed_rate_term_ends_at = '2099-12-31' WHERE id = h;
    EXECUTE format(p_do, h, bill);
    EXECUTE format(p_read, h, bill) INTO got;
    RAISE EXCEPTION 'probe-rollback:%', coalesce(got, 'null');
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('check091.' || p_name, regexp_replace(SQLERRM, '^probe-rollback:', ''), false);
  END;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.pay(p_status text, p_start date, p_end date, p_months int) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT public.activate_fixed_rate_plan(%%1$L, 1000, %L, %L, %s, 0, NULL, NULL, NULL, NULL, ''check091'', %L, %L)', p_start, p_end, p_months, p_status, p_start);
$$;
-- The host's term, then the invoices made here: status and last day.
SELECT set_config('check091.read', $q$
  SELECT (SELECT plan_type || ' ' || coalesce(fixed_rate_term_started_at::text, '-') || ' ' || coalesce(fixed_rate_term_ends_at::text, '-') FROM public.hosts WHERE id = %1$L)
    || ' | ' || (SELECT string_agg(status || ' ' || period_end, ', ' ORDER BY period_end, status) FROM public.invoices WHERE host_id = %1$L AND period_end >= '2098-01-01')
$q$, false);
SELECT set_config('check091.cancel', 'SELECT public.cancel_open_invoice(%2$L, ''check091'')::text', false);

SELECT pg_temp.try('cancel_pending', 'pending', NULL, current_setting('check091.cancel'), current_setting('check091.read'));
SELECT pg_temp.try('cancel_overdue', 'overdue', NULL, current_setting('check091.cancel'), current_setting('check091.read'));
SELECT pg_temp.try('cancel_paid', 'paid', now(), current_setting('check091.cancel'), current_setting('check091.read'));
SELECT pg_temp.try('cancel_paid_answer', 'paid', now(), 'SELECT 1', current_setting('check091.cancel'));
SELECT pg_temp.try('cancel_twice_answer', 'pending', NULL, current_setting('check091.cancel'), current_setting('check091.cancel'));
SELECT pg_temp.try('cancel_missing_answer', 'pending', NULL, 'SELECT 1', 'SELECT public.cancel_open_invoice(gen_random_uuid(), ''check091'')::text');
-- An older debt is not the bill behind the term, so the term stays.
SELECT pg_temp.try('cancel_old', 'overdue', NULL,
  'UPDATE public.invoices SET period_start = ''2098-01-01'', period_end = ''2098-12-31'' WHERE id = %2$L; ' || current_setting('check091.cancel'), current_setting('check091.read'));
SELECT pg_temp.try('replace', 'overdue', NULL, pg_temp.pay('paid', '2099-01-01', '2099-01-31', 1), current_setting('check091.read'));
-- The payment that fails takes the cancellation back with it.
SELECT pg_temp.try('replace_undone', 'overdue', NULL,
  'DO $d$ BEGIN PERFORM public.activate_fixed_rate_plan(%1$L, 1000, ''2098-12-01'', ''2099-01-31'', 1, 0); EXCEPTION WHEN raise_exception THEN NULL; END $d$', current_setting('check091.read'));
SELECT pg_temp.try('paid_term', 'paid', now(), pg_temp.pay('paid', '2099-01-01', '2099-01-31', 1), current_setting('check091.read'));
-- Marked paid once, reopened since: a debt.
SELECT pg_temp.try('reopened', 'overdue', now(), pg_temp.pay('paid', '2099-01-01', '2099-01-31', 1), current_setting('check091.read'));
-- The nightly run: once for a period, and again only after a cancellation.
SELECT pg_temp.try('bill_same', 'pending', NULL, pg_temp.pay('pending', '2099-01-01', '2099-12-31', 12), current_setting('check091.read'));
SELECT pg_temp.try('bill_again', 'pending', NULL, current_setting('check091.cancel') || '; ' || pg_temp.pay('pending', '2099-01-01', '2099-12-31', 12), current_setting('check091.read'));

SELECT check_name, got, expected, CASE WHEN got = expected THEN 'PASS' ELSE 'FAIL' END AS result
FROM (VALUES
  ('a host to probe with exists', CASE WHEN current_setting('check091.host') <> '' THEN 'yes' ELSE 'no' END, 'yes'),
  ('cancelling a pending bill takes its term back', current_setting('check091.cancel_pending'), 'fixed_rate - 2098-12-31 | cancelled 2099-12-31'),
  ('cancelling an overdue bill does too', current_setting('check091.cancel_overdue'), 'fixed_rate - 2098-12-31 | cancelled 2099-12-31'),
  ('a paid bill and its term stay', current_setting('check091.cancel_paid'), 'fixed_rate 2099-01-01 2099-12-31 | paid 2099-12-31'),
  ('and the answer is no', current_setting('check091.cancel_paid_answer'), 'false'),
  ('cancelling twice answers no', current_setting('check091.cancel_twice_answer'), 'false'),
  ('an unknown bill answers no', current_setting('check091.cancel_missing_answer'), 'false'),
  ('cancelling an older debt leaves the term', current_setting('check091.cancel_old'), 'fixed_rate 2099-01-01 2099-12-31 | cancelled 2098-12-31'),
  ('paying for another term cancels the unpaid renewal', current_setting('check091.replace'), 'fixed_rate 2099-01-01 2099-01-31 | paid 2099-01-31, cancelled 2099-12-31'),
  ('a payment that fails cancels nothing', current_setting('check091.replace_undone'), 'fixed_rate 2099-01-01 2099-12-31 | overdue 2099-12-31'),
  ('a paid term is still not sold twice', current_setting('check091.paid_term'), 'ALREADY_ACTIVE'),
  ('a bill once marked paid is not replaced', current_setting('check091.reopened'), 'ALREADY_ACTIVE'),
  ('a period is billed once', current_setting('check091.bill_same'), 'fixed_rate 2099-01-01 2099-12-31 | pending 2099-12-31'),
  ('and again after its bill was cancelled', current_setting('check091.bill_again'), 'fixed_rate 2099-01-01 2099-12-31 | cancelled 2099-12-31, pending 2099-12-31'),
  ('only the service role may cancel', concat_ws(' ',
    has_function_privilege('anon', 'public.cancel_open_invoice(uuid, text)', 'EXECUTE'),
    has_function_privilege('authenticated', 'public.cancel_open_invoice(uuid, text)', 'EXECUTE'),
    has_function_privilege('service_role', 'public.cancel_open_invoice(uuid, text)', 'EXECUTE')), 'f f t'),
  ('only the service role may start a term', concat_ws(' ',
    has_function_privilege('anon', 'public.activate_fixed_rate_plan(uuid, integer, date, date, integer, numeric, text, text, text, jsonb, text, text, date)', 'EXECUTE'),
    has_function_privilege('authenticated', 'public.activate_fixed_rate_plan(uuid, integer, date, date, integer, numeric, text, text, text, jsonb, text, text, date)', 'EXECUTE'),
    has_function_privilege('service_role', 'public.activate_fixed_rate_plan(uuid, integer, date, date, integer, numeric, text, text, text, jsonb, text, text, date)', 'EXECUTE')), 'f f t'),
  ('there is one of each function', (SELECT string_agg(proname || ' ' || n, ', ' ORDER BY proname) FROM (SELECT proname::text, count(*) n FROM pg_proc WHERE proname IN ('cancel_open_invoice', 'activate_fixed_rate_plan') GROUP BY 1) p), 'activate_fixed_rate_plan 1, cancel_open_invoice 1'),
  ('no invoice was added or lost', (SELECT count(*) FROM public.invoices)::text, current_setting('check091.before'))
) AS t(check_name, got, expected);
