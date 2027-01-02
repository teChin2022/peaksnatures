-- ============================================================================
-- 091: an unpaid invoice can be cancelled, and an unpaid renewal replaced.
--
-- WHY
-- The nightly run bills a lapsed Fixed Rate host for their last term again. An
-- unpaid invoice then barred them from every other term and plan, so a host
-- billed for 12 months who wanted one could only pay for the 12, and nobody,
-- an admin included, could take the invoice back.
--
-- WHAT
--   * invoices.status may be 'cancelled'. Such a row blocks nobody, is owed by
--     nobody and counts in no total: every reader asks for the statuses it wants.
--   * cancel_open_invoice() cancels one unpaid invoice. Issuing a renewal moved
--     the host's term forward before it was paid (070), so cancelling it moves
--     the term back to the day before that period. Called by the admin's Cancel
--     and by the host's switch to Commission.
--   * activate_fixed_rate_plan(), same signature and grants as 070:
--       - 'paid' first cancels the unpaid renewal behind the host's current
--         term, if there is one, so the payment and the cancellation commit
--         together. An invoice that was ever marked paid (paid_at is set) is a
--         debt, not a renewal nobody took up, and is left alone.
--       - 'pending' no longer takes a cancelled invoice for the bill of the same
--         period. It would have written nothing, every night, for a host still
--         on Fixed Rate.
--
-- ORDER: apply this BEFORE deploying the code. The other way round, a host who
-- pays for another term over an unpaid renewal is refused after their slip is
-- spent. It is safe with the code that is live now, which never cancels.
--
-- Rollback (deploy the old code first; cancelled invoices become unpaid again,
-- so look at them before running this):
--   re-run supabase/migrations/070_fixed_rate_term_rpc.sql from CREATE OR REPLACE on;
--   DROP FUNCTION public.cancel_open_invoice(UUID, TEXT);
--   UPDATE public.invoices SET status = 'overdue' WHERE status = 'cancelled';
--   ALTER TABLE public.invoices DROP CONSTRAINT invoices_status_check,
--     ADD CONSTRAINT invoices_status_check CHECK (status IN ('pending', 'paid', 'overdue'));
--
-- Checks: supabase/tests/091_cancel_open_invoice.sql.
-- ============================================================================

-- The CHECK written inline in 038, under the name Postgres gave it.
ALTER TABLE public.invoices
  DROP CONSTRAINT IF EXISTS invoices_status_check,
  ADD CONSTRAINT invoices_status_check CHECK (status IN ('pending', 'paid', 'overdue', 'cancelled'));

CREATE OR REPLACE FUNCTION public.cancel_open_invoice(p_invoice_id UUID, p_cancelled_by TEXT)
RETURNS BOOLEAN
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_host_id UUID;
  v_start DATE;
  v_end DATE;
BEGIN
  SELECT i.host_id, i.period_start, i.period_end INTO v_host_id, v_start, v_end
  FROM invoices i WHERE i.id = p_invoice_id;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- The lock every billing function takes for this host.
  PERFORM pg_advisory_xact_lock(hashtext(v_host_id::text));

  -- Conditional, so a payment that landed first wins and nothing below runs.
  UPDATE invoices
  SET status = 'cancelled', updated_by = p_cancelled_by
  WHERE id = p_invoice_id AND status IN ('pending', 'overdue');
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE hosts
  SET fixed_rate_term_ends_at    = v_start - 1,
      fixed_rate_term_started_at = NULL,
      updated_by                 = p_cancelled_by
  WHERE id = v_host_id
    AND plan_type = 'fixed_rate'
    AND fixed_rate_term_ends_at = v_end;

  RETURN true;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.cancel_open_invoice(UUID, TEXT) IS
  'Cancel one unpaid invoice and, when it is the bill for the host''s current Fixed Rate term, move that term back to the day before it. Returns false and writes nothing when the invoice is missing, paid or already cancelled. Called by PATCH /api/admin/invoices/[id]/status, POST /api/host/plan/switch (to Commission) and activate_fixed_rate_plan.';

REVOKE ALL ON FUNCTION public.cancel_open_invoice(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_open_invoice(UUID, TEXT) TO service_role;

-- 070's function. Changed: the renewal cancelled at the top of 'paid', and the
-- status test in 'pending'.
CREATE OR REPLACE FUNCTION public.activate_fixed_rate_plan(
  p_host_id UUID,
  p_amount INTEGER,
  p_period_start DATE,
  p_period_end DATE,
  p_term_months INTEGER,
  p_discount_pct NUMERIC,
  p_slip_url TEXT DEFAULT NULL,
  p_slip_hash TEXT DEFAULT NULL,
  p_slip_trans_ref TEXT DEFAULT NULL,
  p_easyslip_response JSONB DEFAULT NULL,
  p_created_by TEXT DEFAULT 'host',
  p_status TEXT DEFAULT 'paid',
  p_due_date DATE DEFAULT NULL
)
RETURNS TABLE(invoice_id UUID)
SET search_path = public
AS $$
DECLARE
  v_invoice_id UUID;
  v_unpaid_renewal UUID;
BEGIN
  IF p_status NOT IN ('paid', 'pending') THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  -- Same lock the wallet RPCs take, so a concurrent commission deduction or
  -- top-up for this host serialises against the plan change.
  PERFORM pg_advisory_xact_lock(hashtext(p_host_id::text));

  IF p_status = 'paid' THEN
    -- The bill behind the current term, never paid: the same test as
    -- unpaidRenewalBill() in src/lib/billing-calc.ts.
    SELECT i.id INTO v_unpaid_renewal
    FROM invoices i
    JOIN hosts h ON h.id = i.host_id
    WHERE i.host_id = p_host_id
      AND h.plan_type = 'fixed_rate'
      AND i.period_end = h.fixed_rate_term_ends_at
      AND i.status IN ('pending', 'overdue')
      AND i.paid_at IS NULL
    LIMIT 1;
    IF FOUND THEN
      PERFORM cancel_open_invoice(v_unpaid_renewal, p_created_by);
    END IF;

    IF EXISTS (
      SELECT 1 FROM hosts
      WHERE id = p_host_id
        AND plan_type = 'fixed_rate'
        AND fixed_rate_term_ends_at >= p_period_start
    ) THEN
      RAISE EXCEPTION 'ALREADY_ACTIVE';
    END IF;
  END IF;

  IF p_status = 'pending' THEN
    SELECT i.id INTO v_invoice_id
    FROM invoices i
    WHERE i.host_id = p_host_id
      AND i.period_start = p_period_start
      AND i.period_end = p_period_end
      AND i.status <> 'cancelled'
    LIMIT 1;

    IF FOUND THEN
      RETURN QUERY SELECT v_invoice_id;
      RETURN;
    END IF;
  END IF;

  INSERT INTO invoices (
    host_id, amount, period_start, period_end, status, paid_at, due_date,
    term_months, discount_pct,
    slip_url, slip_hash, slip_trans_ref, easyslip_verified, easyslip_response,
    created_by, updated_by
  )
  VALUES (
    p_host_id, p_amount, p_period_start, p_period_end, p_status,
    CASE WHEN p_status = 'paid' THEN now() END,
    COALESCE(p_due_date, p_period_start),
    p_term_months, p_discount_pct,
    p_slip_url, p_slip_hash, p_slip_trans_ref, p_slip_hash IS NOT NULL, p_easyslip_response,
    p_created_by, p_created_by
  )
  RETURNING id INTO v_invoice_id;

  UPDATE hosts
  SET plan_type                  = 'fixed_rate',
      fixed_rate_term_months     = p_term_months,
      fixed_rate_term_started_at = p_period_start,
      fixed_rate_term_ends_at    = p_period_end,
      -- A started term supersedes anything that was scheduled, and clears the
      -- free trial the host may have been on.
      plan_pending_type          = NULL,
      plan_pending_effective_at  = NULL,
      plan_pending_term_months   = NULL,
      plan_free_expires_at       = NULL,
      updated_by                 = p_created_by
  WHERE id = p_host_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'HOST_NOT_FOUND';
  END IF;

  RETURN QUERY SELECT v_invoice_id;
END;
$$ LANGUAGE plpgsql;

COMMENT ON FUNCTION public.activate_fixed_rate_plan(UUID, INTEGER, DATE, DATE, INTEGER, NUMERIC, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, DATE) IS
  'Atomically start a Fixed Rate term and write the invoice behind it. Called by POST /api/host/plan/activate (paid, verified slip), the billing cron (pending: renewals and lapsed-term billing) and the admin Set Plan route (paid, settled offline). Callers compute amount and period. A paid call first cancels the unpaid renewal behind the current term (091), then raises ALREADY_ACTIVE over a running one; HOST_NOT_FOUND for a missing host; a pending call for a period already invoiced, and not cancelled, returns that invoice and writes nothing; a duplicate slip_trans_ref raises unique_violation.';

-- Replacing a function keeps its grants. Stated again, naming anon and
-- authenticated, which 070 left to PUBLIC.
REVOKE ALL ON FUNCTION public.activate_fixed_rate_plan(UUID, INTEGER, DATE, DATE, INTEGER, NUMERIC, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_fixed_rate_plan(UUID, INTEGER, DATE, DATE, INTEGER, NUMERIC, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, DATE) TO service_role;
