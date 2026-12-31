-- ============================================================================
-- 090: separate counters for adults, older children and young children.
--
-- WHY
-- A host can let guests pick each type on its own, with its own limit and extra
-- price per night (docs/guest-types-plan.md). Per house, off by default: a house
-- with guest_types_enabled = false works exactly as before.
--
-- WHAT
-- Ten columns on rooms and two CHECKs. No new table and no new policy. The
-- house's own limit stays rooms.max_guests. Bookings need nothing new:
-- num_guests, guest_pricing_label and guest_pricing_surcharge already hold the
-- total, the words and the extra price per night.
--
-- WHO
-- As for the rest of rooms: anyone reads (the guest page shows these numbers),
-- the owner writes their own houses (000), staff as 081 allows.
--
-- ORDER: apply this BEFORE deploying the code. The booking routes read these
-- columns by name, so the other way round every booking fails. It is safe with
-- the code that is live now.
--
-- Existing rows stay valid: the switch is false and the rest is NULL, and a
-- CHECK that evaluates to NULL passes.
--
-- Rollback (deploy the old code first; loses the counter settings, bookings
-- keep their numbers and words):
--   ALTER TABLE public.rooms
--     DROP CONSTRAINT rooms_guest_types_complete, DROP CONSTRAINT rooms_guest_types_ranges,
--     DROP COLUMN guest_types_enabled, DROP COLUMN included_guests,
--     DROP COLUMN adult_max, DROP COLUMN adult_extra_price,
--     DROP COLUMN child_max, DROP COLUMN child_max_age, DROP COLUMN child_extra_price,
--     DROP COLUMN infant_max, DROP COLUMN infant_max_age, DROP COLUMN infant_extra_price;
--
-- Checks: supabase/tests/090_guest_types.sql.
-- ============================================================================

ALTER TABLE public.rooms
  ADD COLUMN guest_types_enabled BOOLEAN NOT NULL DEFAULT false,
  -- Guests the house's own price covers. Filled by adults first, then older children, then young ones.
  ADD COLUMN included_guests     INTEGER,
  ADD COLUMN adult_max           INTEGER,
  ADD COLUMN adult_extra_price   INTEGER,
  -- NULL: the house takes no children.
  ADD COLUMN child_max           INTEGER,
  ADD COLUMN child_max_age       INTEGER,
  ADD COLUMN child_extra_price   INTEGER,
  -- NULL: one child type only.
  ADD COLUMN infant_max          INTEGER,
  ADD COLUMN infant_max_age      INTEGER,
  ADD COLUMN infant_extra_price  INTEGER,
  ADD CONSTRAINT rooms_guest_types_ranges CHECK (
    included_guests >= 1 AND adult_max >= 1 AND child_max >= 1 AND infant_max >= 1
    AND adult_extra_price >= 0 AND child_extra_price >= 0 AND infant_extra_price >= 0
    AND child_max_age BETWEEN 0 AND 17 AND infant_max_age BETWEEN 0 AND 17
  ),
  ADD CONSTRAINT rooms_guest_types_complete CHECK (
    NOT guest_types_enabled OR (
      included_guests IS NOT NULL AND adult_max IS NOT NULL AND adult_extra_price IS NOT NULL
      AND (child_max IS NULL OR (child_max_age IS NOT NULL AND child_extra_price IS NOT NULL))
      AND (infant_max IS NULL OR (child_max IS NOT NULL AND infant_max_age IS NOT NULL
           AND infant_extra_price IS NOT NULL AND infant_max_age < child_max_age))
    )
  );
