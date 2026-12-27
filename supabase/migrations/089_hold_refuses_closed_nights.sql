-- ============================================================================
-- 089: a guest cannot hold nights the host has closed.
--
-- WHY
-- acquire_booking_hold checks bookings and other guests' holds, not
-- blocked_dates. A guest whose page was opened before the host closed the
-- nights could hold them, see the QR code and transfer, and only then be
-- refused by create_booking_atomic, which does check them.
--
-- WHAT
-- The same function as 049, plus one check: nights closed for the house, or for
-- the whole homestay (room_id IS NULL), raise DATES_BLOCKED, the error the
-- booking functions raise. Nothing else changes. The check comes after the
-- booking check, so nights that are both booked and closed say
-- DATES_UNAVAILABLE as before.
--
-- Same signature, so the grants 076 set (service_role only) stay. No data is
-- changed; a hold already taken is not re-checked.
--
-- ORDER: deploy the code first, then apply this. The other order is safe too,
-- but until the code is live a guest refused here reads a general error.
--
-- Rollback: run the CREATE OR REPLACE FUNCTION in
-- 049_booking_hold_phone_takeover.sql (step 3 only) again.
--
-- Checks: supabase/tests/089_hold_refuses_closed_nights.sql.
-- ============================================================================

CREATE OR REPLACE FUNCTION acquire_booking_hold(
  p_room_id UUID,
  p_check_in DATE,
  p_check_out DATE,
  p_session_id TEXT,
  p_hold_minutes INT DEFAULT 5,
  p_guest_phone TEXT DEFAULT NULL
) RETURNS UUID AS $$
DECLARE
  v_room_qty INT;
  v_homestay_id UUID;
  v_active_count INT;
  v_hold_id UUID;
  v_phone TEXT := NULLIF(trim(p_guest_phone), '');
BEGIN
  -- Serialize concurrent hold attempts for the same room
  PERFORM pg_advisory_xact_lock(hashtext(p_room_id::text));

  -- Get room quantity
  SELECT quantity, homestay_id INTO v_room_qty, v_homestay_id FROM rooms WHERE id = p_room_id;
  IF v_room_qty IS NULL THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  -- Delete expired holds for this room (opportunistic cleanup)
  DELETE FROM booking_holds WHERE room_id = p_room_id AND expires_at <= NOW();

  -- Same-phone takeover: drop any overlapping holds owned by this phone
  -- before computing conflicts. This lets a returning guest reclaim their
  -- own orphaned hold from a previous browser session.
  IF v_phone IS NOT NULL THEN
    DELETE FROM booking_holds
    WHERE room_id = p_room_id
      AND guest_phone = v_phone
      AND check_in < p_check_out
      AND check_out > p_check_in;
  END IF;

  -- First check: confirmed bookings alone
  SELECT COUNT(*) INTO v_active_count
  FROM bookings
  WHERE room_id = p_room_id
    AND status IN ('pending', 'confirmed', 'verified')
    AND check_in < p_check_out
    AND check_out > p_check_in;

  IF v_active_count >= v_room_qty THEN
    RAISE EXCEPTION 'DATES_UNAVAILABLE';
  END IF;

  -- New in 089: nights the host closed, for this house or the whole homestay
  IF EXISTS (
    SELECT 1 FROM blocked_dates
    WHERE (room_id = p_room_id OR (room_id IS NULL AND homestay_id = v_homestay_id))
      AND date >= p_check_in
      AND date < p_check_out
  ) THEN
    RAISE EXCEPTION 'DATES_BLOCKED';
  END IF;

  -- Second check: bookings + active holds from other sessions
  SELECT COUNT(*) INTO v_active_count FROM (
    SELECT id FROM booking_holds
    WHERE room_id = p_room_id
      AND expires_at > NOW()
      AND session_id != p_session_id
      AND check_in < p_check_out
      AND check_out > p_check_in
    UNION ALL
    SELECT id FROM bookings
    WHERE room_id = p_room_id
      AND status IN ('pending', 'confirmed', 'verified')
      AND check_in < p_check_out
      AND check_out > p_check_in
  ) AS active;

  IF v_active_count >= v_room_qty THEN
    RAISE EXCEPTION 'DATES_HELD';
  END IF;

  -- Upsert: create or refresh hold for this session
  INSERT INTO booking_holds (room_id, check_in, check_out, session_id, expires_at, guest_phone)
  VALUES (p_room_id, p_check_in, p_check_out, p_session_id, NOW() + (p_hold_minutes || ' minutes')::interval, v_phone)
  ON CONFLICT (room_id, session_id, check_in, check_out)
  DO UPDATE SET
    expires_at = NOW() + (p_hold_minutes || ' minutes')::interval,
    guest_phone = COALESCE(EXCLUDED.guest_phone, booking_holds.guest_phone)
  RETURNING id INTO v_hold_id;

  RETURN v_hold_id;
END;
$$ LANGUAGE plpgsql;
