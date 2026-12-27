-- ============================================================================
-- 088: the database itself refuses overlapping bookings of a house.
--
-- WHY
-- "One house, one booking per night" was checked only inside the booking
-- functions (acquire_booking_hold, create_booking_atomic,
-- create_booking_group_atomic, approve_date_change_atomic). A write that does
-- not go through them, or a live copy of one that is out of date, could sell
-- the same nights twice.
--
-- WHAT
-- A BEFORE trigger on bookings applies the functions' own rule to every write
-- that takes nights: a new booking, a move to other dates or another house, or
-- a cancelled booking brought back.
--   * pending, verified and confirmed bookings hold their nights; cancelled,
--     rejected and completed ones do not (a guest who leaves early frees the
--     rest of the stay on purpose).
--   * rooms.quantity bookings fit per night, 1 for a single house.
--   * Leaving and arriving on the same day is not an overlap.
-- It takes the lock the functions take (one per house, until the transaction
-- ends), so two bookings at the same moment cannot both pass. It raises their
-- error, naming the house as create_booking_group_atomic does; the API routes
-- already answer that with a 409.
--
-- EXISTING ROWS are not checked or changed. Duplicates already in the table
-- stay, and can still be confirmed, paid, completed or cancelled: a booking
-- that already holds its nights is not checked again until they change.
--
-- Needs no code change: apply it at any time.
--
-- Rollback:
--   DROP TRIGGER IF EXISTS trg_bookings_no_overlap ON public.bookings;
--   DROP FUNCTION IF EXISTS public.bookings_no_overlap();
--
-- Checks: supabase/tests/088_bookings_no_overlap.sql.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.bookings_no_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_quantity INT;
  v_taken INT;
BEGIN
  IF NEW.room_id IS NULL OR NEW.status NOT IN ('pending', 'verified', 'confirmed') THEN
    RETURN NEW;
  END IF;

  -- Already holding these nights: confirming or paying takes nothing new.
  IF TG_OP = 'UPDATE'
     AND OLD.status IN ('pending', 'verified', 'confirmed')
     AND (OLD.room_id, OLD.check_in, OLD.check_out) IS NOT DISTINCT FROM (NEW.room_id, NEW.check_in, NEW.check_out) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(NEW.room_id::text));

  SELECT quantity INTO v_quantity FROM public.rooms WHERE id = NEW.room_id;

  SELECT count(*) INTO v_taken
  FROM public.bookings
  WHERE room_id = NEW.room_id
    AND id <> NEW.id
    AND status IN ('pending', 'verified', 'confirmed')
    AND check_in < NEW.check_out
    AND check_out > NEW.check_in;

  IF v_taken >= COALESCE(v_quantity, 1) THEN
    RAISE EXCEPTION 'DATES_UNAVAILABLE:%', NEW.room_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_bookings_no_overlap
  BEFORE INSERT OR UPDATE OF room_id, check_in, check_out, status ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_no_overlap();
