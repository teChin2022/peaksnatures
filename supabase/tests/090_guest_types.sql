-- Checks for migration 090 (guest type counters on rooms). Run the whole file in
-- the Supabase SQL editor AFTER applying 090. It changes nothing: every write it
-- tries is rolled back inside its own block (or refused). The last statement
-- returns one row per check; every row should say PASS, or SKIP for the
-- other-host check when only one host has a house.
-- pgTAP is owed (not set up yet).

-- A house, the login of its owner, and a house of another host.
SELECT set_config('check090.' || k, coalesce(v, ''), false)
FROM (
  SELECT r.id AS room, ho.user_id AS owner,
    (SELECT r2.id FROM public.rooms r2 JOIN public.homestays h2 ON h2.id = r2.homestay_id WHERE h2.host_id <> h.host_id LIMIT 1) AS other
  FROM public.rooms r
  JOIN public.homestays h ON h.id = r.homestay_id
  JOIN public.hosts ho ON ho.id = h.host_id
  LIMIT 1
) p, LATERAL (VALUES ('room', p.room::text), ('owner', p.owner::text), ('other', p.other::text)) AS t(k, v);

-- Sets columns on one house and records what happened; a write that worked is rolled back.
CREATE OR REPLACE FUNCTION pg_temp.try(name text, room text, columns text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int;
BEGIN
  BEGIN
    EXECUTE format('UPDATE public.rooms SET %s WHERE id = %L', columns, nullif(room, ''));
    GET DIAGNOSTICS n = ROW_COUNT;
    RAISE EXCEPTION 'probe-rollback:%', n;
  EXCEPTION
    -- No permission, or a row the login cannot touch: both are "cannot".
    WHEN insufficient_privilege THEN PERFORM set_config('check090.' || name, 'cannot', false);
    WHEN check_violation THEN PERFORM set_config('check090.' || name, 'check violation', false);
    WHEN raise_exception THEN
      PERFORM set_config('check090.' || name,
        CASE WHEN SQLERRM = 'probe-rollback:0' THEN 'cannot' WHEN SQLERRM LIKE 'probe-rollback:%' THEN 'allowed' ELSE 'error: ' || SQLERRM END, false);
    WHEN OTHERS THEN PERFORM set_config('check090.' || name, 'error: ' || SQLERRM, false);
  END;
END $$;

SELECT set_config('check090.adults', 'guest_types_enabled = true, included_guests = 2, adult_max = 4, adult_extra_price = 300', false),
       set_config('check090.child', ', child_max = 3, child_max_age = 12, child_extra_price = 150', false),
       set_config('check090.infant', ', infant_max = 2, infant_max_age = 3, infant_extra_price = 0', false);

-- What was there before, to prove nothing was left behind.
SELECT set_config('check090.on_before', (SELECT count(*)::text FROM public.rooms WHERE guest_types_enabled), false);

-- As a guest without a session --------------------------------------------------
SELECT set_config('request.jwt.claims', json_build_object('role', 'anon')::text, false);
SET ROLE anon;
SELECT set_config('check090.anon_read', (SELECT count(guest_types_enabled)::text FROM public.rooms WHERE id::text = current_setting('check090.room')), false);
SELECT pg_temp.try('anon_write', current_setting('check090.room'), current_setting('check090.adults'));
RESET ROLE;

-- As a signed-in user who owns nothing --------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', '00000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
SET ROLE authenticated;
SELECT pg_temp.try('stranger_write', current_setting('check090.room'), current_setting('check090.adults'));
RESET ROLE;

-- As the owner --------------------------------------------------------------------
SELECT set_config('request.jwt.claims',
  json_build_object('sub', current_setting('check090.owner'), 'role', 'authenticated')::text, false);
SET ROLE authenticated;
SELECT pg_temp.try('owner_write', current_setting('check090.room'), current_setting('check090.adults') || current_setting('check090.child') || current_setting('check090.infant'));
SELECT pg_temp.try('owner_other', current_setting('check090.other'), current_setting('check090.adults'));
RESET ROLE;

-- The CHECKs, which hold for every role ---------------------------------------------
SET ROLE service_role;
SELECT pg_temp.try('adults_only', current_setting('check090.room'), current_setting('check090.adults'));
SELECT pg_temp.try('one_child', current_setting('check090.room'), current_setting('check090.adults') || current_setting('check090.child'));
SELECT pg_temp.try('off_keeps', current_setting('check090.room'), replace(current_setting('check090.adults'), 'true', 'false'));
SELECT pg_temp.try('on_empty', current_setting('check090.room'), 'guest_types_enabled = true');
SELECT pg_temp.try('infant_alone', current_setting('check090.room'), current_setting('check090.adults') || current_setting('check090.infant'));
SELECT pg_temp.try('child_no_price', current_setting('check090.room'), current_setting('check090.adults') || ', child_max = 3, child_max_age = 12');
SELECT pg_temp.try('same_age', current_setting('check090.room'), current_setting('check090.adults') || current_setting('check090.child') || replace(current_setting('check090.infant'), 'age = 3', 'age = 12'));
SELECT pg_temp.try('minus_price', current_setting('check090.room'), 'adult_extra_price = -1');
SELECT pg_temp.try('no_adults', current_setting('check090.room'), 'adult_max = 0');
RESET ROLE;
SELECT set_config('request.jwt.claims', '', false);

-- Results --------------------------------------------------------------------------
SELECT check_name, got, expected,
  CASE WHEN got = expected THEN 'PASS'
       WHEN check_name LIKE '%another host%' AND current_setting('check090.other') = '' THEN 'SKIP'
       ELSE 'FAIL' END AS result
FROM (VALUES
  ('a house to probe with exists', CASE WHEN current_setting('check090.room') <> '' THEN 'yes' ELSE 'no' END, 'yes'),
  ('all ten columns are there', (SELECT count(*)::text FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'rooms'
    AND column_name IN ('guest_types_enabled', 'included_guests', 'adult_max', 'adult_extra_price', 'child_max', 'child_max_age', 'child_extra_price', 'infant_max', 'infant_max_age', 'infant_extra_price')), '10'),
  ('RLS is still on for rooms', (SELECT relrowsecurity::text FROM pg_class WHERE oid = 'public.rooms'::regclass), 'true'),
  ('a guest can read the settings', current_setting('check090.anon_read'), '1'),
  ('a guest cannot change them', current_setting('check090.anon_write'), 'cannot'),
  ('a signed-in user cannot change a house they do not own', current_setting('check090.stranger_write'), 'cannot'),
  ('the owner can set all three types (rolled back)', current_setting('check090.owner_write'), 'allowed'),
  ('the owner cannot change a house of another host', current_setting('check090.owner_other'), 'cannot'),
  ('adults only is valid', current_setting('check090.adults_only'), 'allowed'),
  ('one child type is valid', current_setting('check090.one_child'), 'allowed'),
  ('switching off keeps the numbers', current_setting('check090.off_keeps'), 'allowed'),
  ('on without numbers is refused', current_setting('check090.on_empty'), 'check violation'),
  ('young children without older ones is refused', current_setting('check090.infant_alone'), 'check violation'),
  ('children without a price is refused', current_setting('check090.child_no_price'), 'check violation'),
  ('young children as old as older ones is refused', current_setting('check090.same_age'), 'check violation'),
  ('a price below 0 is refused', current_setting('check090.minus_price'), 'check violation'),
  ('no adults is refused', current_setting('check090.no_adults'), 'check violation'),
  ('nothing was left behind', (SELECT count(*)::text FROM public.rooms WHERE guest_types_enabled), current_setting('check090.on_before'))
) AS t(check_name, got, expected);
