-- Checks for migration 088 (bookings_no_overlap). Run the whole file in the
-- Supabase SQL editor AFTER applying 088. It writes nothing: every probe books
-- a real house in the year 2099 and is rolled back inside its own block. The
-- last statement returns one row per check; every row should say PASS, or
-- SKIP for the staff check when no host has a staff login.
-- pgTAP is owed (not set up yet).

-- A house to probe with, one whose host has a staff login if there is any.
SELECT set_config('check088.' || k, coalesce(v, ''), false)
FROM (
  SELECT r.id, r.homestay_id, h.user_id AS owner, s.user_id AS staff
  FROM rooms r
  JOIN homestays hs ON hs.id = r.homestay_id
  JOIN hosts h ON h.id = hs.host_id
  LEFT JOIN host_staff s ON s.host_id = h.id
  ORDER BY s.user_id IS NULL, r.quantity
  LIMIT 1
) p, LATERAL (VALUES ('room', p.id::text), ('homestay', p.homestay_id::text), ('owner', p.owner::text), ('staff', p.staff::text)) AS t(k, v);

-- Books every unit of the house for one stay (all of rooms.quantity, or one).
CREATE OR REPLACE FUNCTION pg_temp.book(p_status text, p_in text, p_out text, p_all boolean DEFAULT true) RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO public.bookings (homestay_id, room_id, guest_name, guest_email, guest_phone, check_in, check_out, status)
     SELECT %L, %L, ''check088'', ''a@b.co'', ''0800000000'', %L, %L, %L FROM generate_series(1, %s)',
    current_setting('check088.homestay'), current_setting('check088.room'), p_in, p_out, p_status,
    CASE WHEN p_all THEN (SELECT quantity FROM public.rooms WHERE id = current_setting('check088.room')::uuid) ELSE 1 END);
$$;

-- Runs p_setup, then p_stmt as p_role (and p_user), records what happened to
-- p_stmt, and rolls both back.
CREATE OR REPLACE FUNCTION pg_temp.try(p_name text, p_role text, p_user text, p_setup text, p_stmt text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int; stage text := 'setup';
BEGIN
  BEGIN
    IF p_setup <> '' THEN EXECUTE p_setup; END IF;
    stage := 'probe';
    PERFORM set_config('request.jwt.claims', json_build_object('role', p_role, 'sub', nullif(p_user, ''))::text, true);
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_stmt;
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE EXCEPTION 'probe-rollback:%', n;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('check088.' || p_name, CASE
      WHEN stage = 'setup' THEN 'setup failed: ' || SQLERRM
      WHEN SQLERRM = 'probe-rollback:0' THEN 'no row matched'
      WHEN SQLERRM LIKE 'probe-rollback:%' THEN 'allowed'
      WHEN SQLERRM = 'DATES_UNAVAILABLE:' || current_setting('check088.room') THEN 'dates unavailable'
      WHEN SQLSTATE = '42501' THEN 'no permission'
      ELSE 'error: ' || SQLERRM END, false);
  END;
END $$;

-- As the API routes (service role) ------------------------------------------------
SELECT pg_temp.try('first', 'service_role', '', '', pg_temp.book('confirmed', '2099-01-10', '2099-01-12'));
SELECT pg_temp.try('same', 'service_role', '', pg_temp.book('confirmed', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));
SELECT pg_temp.try('pending', 'service_role', '', pg_temp.book('pending', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));
SELECT pg_temp.try('one_night', 'service_role', '', pg_temp.book('confirmed', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-11', '2099-01-13', false));
SELECT pg_temp.try('turnover', 'service_role', '', pg_temp.book('confirmed', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-12', '2099-01-14', false));
SELECT pg_temp.try('after_cancel', 'service_role', '', pg_temp.book('cancelled', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));
SELECT pg_temp.try('after_completed', 'service_role', '', pg_temp.book('completed', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));
SELECT pg_temp.try('confirm', 'service_role', '', pg_temp.book('pending', '2099-01-10', '2099-01-12'),
  'UPDATE public.bookings SET status = ''confirmed'' WHERE guest_name = ''check088''');
SELECT pg_temp.try('move', 'service_role', '',
  pg_temp.book('confirmed', '2099-01-10', '2099-01-12') || ';' || pg_temp.book('confirmed', '2099-02-10', '2099-02-12', false),
  'UPDATE public.bookings SET check_in = ''2099-01-10'', check_out = ''2099-01-12'' WHERE guest_name = ''check088'' AND check_in = ''2099-02-10''');

-- As a signed-in host, staff login and guest, writing to the table directly ------------
SELECT pg_temp.try('owner_taken', 'authenticated', current_setting('check088.owner'), pg_temp.book('confirmed', '2099-01-10', '2099-01-12'), pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));
SELECT pg_temp.try('owner_free', 'authenticated', current_setting('check088.owner'), '', pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));
-- Bringing a cancelled booking back onto nights that were sold again.
SELECT pg_temp.try(who, 'authenticated', current_setting('check088.' || replace(who, '_revive', '')),
  pg_temp.book('cancelled', '2099-01-10', '2099-01-12', false) || ';' || pg_temp.book('confirmed', '2099-01-10', '2099-01-12'),
  'UPDATE public.bookings SET status = ''confirmed'' WHERE guest_name = ''check088'' AND status = ''cancelled''')
FROM unnest(ARRAY['owner_revive', 'staff_revive']) AS who;
SELECT pg_temp.try('anon', 'anon', '', '', pg_temp.book('confirmed', '2099-01-10', '2099-01-12', false));

-- Results --------------------------------------------------------------------------
SELECT check_name, got, expected,
  CASE WHEN got = expected THEN 'PASS'
       WHEN check_name LIKE 'staff%' AND current_setting('check088.staff') = '' THEN 'SKIP'
       ELSE 'FAIL' END AS result
FROM (VALUES
  ('a house to probe with exists', CASE WHEN current_setting('check088.room') <> '' THEN 'yes' ELSE 'no' END, 'yes'),
  ('the trigger is on', (SELECT tgenabled::text FROM pg_trigger WHERE tgrelid = 'public.bookings'::regclass AND tgname = 'trg_bookings_no_overlap'), 'O'),
  ('a free house can be booked up to its quantity', current_setting('check088.first'), 'allowed'),
  ('the same dates again are refused', current_setting('check088.same'), 'dates unavailable'),
  ('dates of a booking still waiting are refused', current_setting('check088.pending'), 'dates unavailable'),
  ('one shared night is refused', current_setting('check088.one_night'), 'dates unavailable'),
  ('arriving on the day the last guest leaves works', current_setting('check088.turnover'), 'allowed'),
  ('a cancelled booking frees its nights', current_setting('check088.after_cancel'), 'allowed'),
  ('a completed stay frees its nights', current_setting('check088.after_completed'), 'allowed'),
  ('a waiting booking can be confirmed', current_setting('check088.confirm'), 'allowed'),
  ('moving onto taken dates is refused', current_setting('check088.move'), 'dates unavailable'),
  ('owner cannot write over a booking', current_setting('check088.owner_taken'), 'dates unavailable'),
  ('owner can still write to free dates', current_setting('check088.owner_free'), 'allowed'),
  ('owner cannot revive a cancelled booking onto sold dates', current_setting('check088.owner_revive'), 'dates unavailable'),
  ('staff cannot revive a cancelled booking onto sold dates', current_setting('check088.staff_revive'), 'dates unavailable'),
  ('anon still cannot write bookings', current_setting('check088.anon'), 'no permission'),
  ('nothing was left behind', (SELECT count(*)::text FROM public.bookings WHERE guest_name = 'check088'), '0')
) AS t(check_name, got, expected);
