-- Checks for migration 089 (acquire_booking_hold refuses closed nights). Run the
-- whole file in the Supabase SQL editor AFTER applying 089. It writes nothing:
-- every probe uses a real house in the year 2099 and is rolled back inside its
-- own block. The last statement returns one row per check; every row should say
-- PASS, or SKIP for the other-house check when the homestay has one house only.
-- pgTAP is owed (not set up yet).

-- A house to probe with, from a homestay with a second house if there is one.
SELECT set_config('check089.' || k, coalesce(v, ''), false)
FROM (
  SELECT r.id, r.homestay_id, o.id AS other
  FROM rooms r
  LEFT JOIN rooms o ON o.homestay_id = r.homestay_id AND o.id <> r.id
  ORDER BY o.id IS NULL, r.quantity
  LIMIT 1
) p, LATERAL (VALUES ('room', p.id::text), ('homestay', p.homestay_id::text), ('other', p.other::text)) AS t(k, v);

-- Closes one night, for one house or (NULL) the whole homestay.
CREATE OR REPLACE FUNCTION pg_temp.close_night(p_room text, p_date text) RETURNS text LANGUAGE sql AS $$
  SELECT format('INSERT INTO public.blocked_dates (homestay_id, room_id, date) VALUES (%L, %L, %L)', current_setting('check089.homestay'), p_room, p_date);
$$;

-- Books every unit of the house from 10 to 12 January 2099.
CREATE OR REPLACE FUNCTION pg_temp.book() RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO public.bookings (homestay_id, room_id, guest_name, guest_email, guest_phone, check_in, check_out, status)
     SELECT %L, %L, ''check089'', ''a@b.co'', ''0800000000'', ''2099-01-10'', ''2099-01-12'', ''confirmed'' FROM generate_series(1, %s)',
    current_setting('check089.homestay'), current_setting('check089.room'),
    (SELECT quantity FROM public.rooms WHERE id = current_setting('check089.room')::uuid));
$$;

-- Holds every unit of the house from 10 to 12 January 2099, each for another guest.
CREATE OR REPLACE FUNCTION pg_temp.hold_all() RETURNS text LANGUAGE sql AS $$
  SELECT format(
    'INSERT INTO public.booking_holds (room_id, check_in, check_out, session_id, expires_at)
     SELECT %L, ''2099-01-10'', ''2099-01-12'', ''check089-other-'' || n, now() + interval ''10 minutes'' FROM generate_series(1, %s) n',
    current_setting('check089.room'),
    (SELECT quantity FROM public.rooms WHERE id = current_setting('check089.room')::uuid));
$$;

-- Runs p_setup, then asks for a hold from 10 to 12 January 2099 as p_role,
-- records the answer, and rolls both back.
CREATE OR REPLACE FUNCTION pg_temp.try(p_name text, p_role text, p_setup text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE held uuid; stage text := 'setup';
BEGIN
  BEGIN
    IF p_setup <> '' THEN EXECUTE p_setup; END IF;
    stage := 'probe';
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    SELECT public.acquire_booking_hold(current_setting('check089.room')::uuid, '2099-01-10', '2099-01-12', 'check089', 10, NULL) INTO held;
    RAISE EXCEPTION 'probe-rollback:%', CASE WHEN held IS NULL THEN 'no hold' ELSE 'held' END;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('check089.' || p_name, CASE
      WHEN stage = 'setup' THEN 'setup failed: ' || SQLERRM
      WHEN SQLERRM LIKE 'probe-rollback:%' THEN split_part(SQLERRM, ':', 2)
      WHEN SQLSTATE = '42501' THEN 'no permission'
      ELSE SQLERRM END, false);
  END;
END $$;

SELECT pg_temp.try('free', 'service_role', '');
SELECT pg_temp.try('house', 'service_role', pg_temp.close_night(current_setting('check089.room'), '2099-01-11'));
SELECT pg_temp.try('homestay_closed', 'service_role', pg_temp.close_night(NULL, '2099-01-10'));
SELECT pg_temp.try('checkout_day', 'service_role', pg_temp.close_night(current_setting('check089.room'), '2099-01-12'));
SELECT pg_temp.try('night_before', 'service_role', pg_temp.close_night(current_setting('check089.room'), '2099-01-09'));
SELECT pg_temp.try('other_house', 'service_role', pg_temp.close_night(nullif(current_setting('check089.other'), ''), '2099-01-11'))
WHERE current_setting('check089.other') <> '';
SELECT pg_temp.try('booked', 'service_role', pg_temp.book());
SELECT pg_temp.try('booked_and_closed', 'service_role', pg_temp.book() || ';' || pg_temp.close_night(current_setting('check089.room'), '2099-01-11'));
SELECT pg_temp.try('held', 'service_role', pg_temp.hold_all());
SELECT pg_temp.try('anon', 'anon', '');
SELECT pg_temp.try('authenticated', 'authenticated', '');

-- Results --------------------------------------------------------------------------
SELECT check_name, got, expected,
  CASE WHEN got = expected THEN 'PASS'
       WHEN check_name LIKE 'another house%' AND current_setting('check089.other') = '' THEN 'SKIP'
       ELSE 'FAIL' END AS result
FROM (VALUES
  ('a house to probe with exists', CASE WHEN current_setting('check089.room') <> '' THEN 'yes' ELSE 'no' END, 'yes'),
  ('free nights can be held', current_setting('check089.free'), 'held'),
  ('a night closed for the house is refused', current_setting('check089.house'), 'DATES_BLOCKED'),
  ('a night closed for the whole homestay is refused', current_setting('check089.homestay_closed'), 'DATES_BLOCKED'),
  ('a closed check-out day does not matter', current_setting('check089.checkout_day'), 'held'),
  ('a closed night before the stay does not matter', current_setting('check089.night_before'), 'held'),
  ('another house being closed does not matter', current_setting('check089.other_house', true), 'held'),
  ('booked nights are still refused', current_setting('check089.booked'), 'DATES_UNAVAILABLE'),
  ('booked and closed nights say booked', current_setting('check089.booked_and_closed'), 'DATES_UNAVAILABLE'),
  ('nights another guest holds are still refused', current_setting('check089.held'), 'DATES_HELD'),
  ('anon still cannot call it', current_setting('check089.anon'), 'no permission'),
  ('a signed-in user still cannot call it', current_setting('check089.authenticated'), 'no permission'),
  ('nothing was left behind',
    ((SELECT count(*) FROM public.booking_holds WHERE session_id LIKE 'check089%')
     + (SELECT count(*) FROM public.bookings WHERE guest_name = 'check089')
     + (SELECT count(*) FROM public.blocked_dates WHERE date BETWEEN '2099-01-09' AND '2099-01-12'))::text, '0')
) AS t(check_name, got, expected);
