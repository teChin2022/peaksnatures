# Host billing plans and the billing calendar

Moved out of CLAUDE.md on 2026-12-18 to keep it short; the rules are unchanged. Billing and billing dates always count as a large change (CLAUDE.md §4).

## Host billing plans

`hosts.plan_type`: `free`, `commission` (per-booking cut from a prepaid wallet)
or `fixed_rate` (monthly, always billed upfront). Plan changes apply at once.

- **Free is a 3-month trial from approval** (2027-01-02; it was 1 month). `freeTrialEndsAt()` in
  `src/lib/plan-expiry.ts` sets the last free day, for the approve route and the admin's question alike, from
  the Bangkok day. Hosts approved before keep their date; an admin changes it with Set Plan. The home page
  and the host manual name the length too; a test ties the home page to `FREE_TRIAL_MONTHS`.
- **Fixed Rate is paid before it starts.** `POST /api/host/plan/switch` returns
  402 `PAYMENT_REQUIRED` with a quote and writes nothing.
  `POST /api/host/plan/activate` recomputes the amount server-side, verifies
  the slip with EasySlip, then `activate_fixed_rate_plan` writes the paid
  invoice and flips the plan in one transaction. An abandoned payment leaves
  nothing behind.
- `activate_fixed_rate_plan` (070, replaced by 091) is the **only** writer of a Fixed Rate term
  and its invoice: `paid` for activation, renewal and admin Set Plan; `pending`
  for the cron's lapsed-term billing and legacy renewals. Never write the two
  in separate calls; a failure between them leaves an unbilled term.
- `fixedRateStartDate()` picks the start for every quote and charge (host
  switch, activation, admin Set Plan and its dialog). From Free or Commission,
  `computeImmediateFixedRateInvoice` (`src/lib/billing.ts`) prorates the rest
  of the month at the day rate, plus whole discounted months. A lapsed term
  restarts from the 1st. A running term renews like an activation and starts
  the day after it ends. `term_months = 1` means the cron bills month by month,
  but only while a 1-month tier is offered.
- The cron bills a lapsed term (ended or never set) **every day**: the host's
  last term again with its discount, or the shortest tier still offered
  (`renewalTermMonths`, `src/lib/billing-calc.ts`, also quoted on the host's
  billing card), from the 1st of the current month, due the 1st itself if billed on the 1st (blocked from 00:00
  on the 2nd), else five days out
  (`src/app/api/cron/billing/lapsed.ts`). A host still owing an invoice is
  skipped, so bills never stack.
- **An unpaid renewal does not hold the host** (091, 2027-01-01). Issuing that
  bill already moved the term on, so while it is the only open invoice, was
  never marked paid and ends with the host's term (`unpaidRenewalBill`), the
  host may pay for another term or move to Commission instead. They are priced
  as if it had not been issued (`beforeBill`). `activate_fixed_rate_plan`
  cancels it in the transaction that records the new payment, so a payment
  given up on cancels nothing; the switch to Commission calls
  `cancel_open_invoice`. Any other open invoice is a debt and comes first.
- `invoices.status = 'cancelled'` is written only by `cancel_open_invoice` (091),
  which also takes the term back to the day before the bill. Admins cancel from
  `/admin/billing`; a host who then stays on Fixed Rate unpaid is billed again by
  the next nightly run. Logged as `INVOICE_CANCELLED`.
- Nothing writes `plan_pending_*` any more. The cron's apply-pending section
  only drains old rows; don't delete it until they have aged out.
- To Commission: in place, wallet at least `LOW_WALLET_THRESHOLD` (฿300).
  Leaving Fixed Rate mid-term forfeits the rest, no refund (`forfeited_days` in
  the audit log). To Fixed Rate: wallet at least ฿0 (`WALLET_NEGATIVE`; Fixed
  Rate never collects a wallet debt) and no open invoice (`UNPAID_INVOICE`)
  other than an unpaid renewal, from any plan: an admin can move a host who owes one to Commission or Free,
  and it blocks them again the moment they are back on Fixed Rate.
- `/plan/activate` prices off the Bangkok day of the transfer. In the hour after
  midnight it also takes the day before's price, which is what the host was
  shown, and the term then starts that day.
- Platform payment routes (activate, wallet top-up, invoice pay) refuse
  everything they can **before** calling EasySlip, which flags a verified slip
  as a duplicate forever, so a later refusal strands a real transfer. Those are
  logged as `PLATFORM_PAYMENT_REJECTED` (with the transRef) for an admin to
  settle by hand. When `/plan/activate` refuses before that call because the
  wallet or an invoice got in the way after the quote, it logs
  `PLATFORM_PAYMENT_STOPPED` instead: that slip still works, so never settle it.

## Commission: charges that fail, and the wallet block

- `deductCommission` and `refundCommission` answer `done`, `nothing` or
  `failed`. Every failure is queued in the billing retry queue.
- After the queue, the cron charges what was missed without a trace
  (`src/app/api/cron/billing/missed-commissions.ts`): confirmed or completed
  bookings changed in the last 14 days, charged before or made after the host
  moved to Commission. Admins get the count on LINE.
- A date change refunds and recharges only a booking that was charged before.
- **A wallet at ฿0 or less has one more day** (2027-01-01; it was 8 days, and
  only below ฿0). Reached on 10 Jan at any hour: top up by the end of the 11th,
  or bookings stop at 00:00 on the 12th. They open again above ฿0, so a top-up
  to exactly ฿0 is not enough and buys no new day. `bookingsStopOn()` in
  `src/lib/plan-expiry.ts` is the only place that works the day out, for Free
  too; pages and messages must take it from there.
- The clock is `hosts.wallet_negative_since`, kept by the trigger
  `trg_hosts_wallet_clock` (092) on every change of the balance or the plan,
  whoever makes it. The `CASE` inside the older wallet functions no longer
  decides it. A host moved to Commission starts a fresh clock. Admin Set Plan
  does not require money in the wallet; its form warns instead.
- The AI assistant's daily charge never takes a wallet below ฿0 but can take it
  to ฿0, which starts the clock like any other charge.
- Messages (`src/lib/wallet-block.ts`): at the charge that leaves ฿0 or less, on
  the last day to top up, and when bookings stop. A host within their credit
  limit (`wallet_credit_limit`, set only in the database) is never stopped and
  hears only the first.
- An account that owes money (wallet debt or open invoices) cannot be deleted
  (409 `OWES_MONEY`).

## The billing calendar (Asia/Bangkok)

Every billing date is a **calendar day in Asia/Bangkok**, never a UTC day or
the server's or browser's local day. `src/lib/billing-dates.ts` is the only
source: `billingToday()` (today's Bangkok date as a Date at UTC midnight) and
`billingTodayStr()` (`YYYY-MM-DD`, for DATE columns).

- Never decide "today" with `new Date().toISOString().split("T")[0]` or
  `now.getUTC*()`. Vercel runs in UTC, so for the first seven hours of every
  Thai day they return yesterday (once: a ฿24 stub for 31 August billed to a
  host paying at 01:00 on 1 September). `toISOString()` is UTC in the browser
  too.
- Reading parts back from an anchor with `getUTC*()` is fine: anchors sit at
  UTC midnight carrying the Bangkok date. `computeImmediateFixedRateInvoice`
  and `cronBillingDates` do it on purpose.
- End dates include their day: a term is active on `fixed_rate_term_ends_at`
  (`>= today`); an invoice blocks from the day after `due_date`
  (`due_date.lt.today`); the last free day is `plan_free_expires_at` (Day 0
  active, Day +1 the last day to choose a plan, blocked from Day +2;
  `src/lib/plan-expiry.ts`). Free hosts are told 3 days before, on Day 0 and on
  Day +2 (`src/app/api/cron/billing/free-plan.ts`), by LINE, SMS or email.
- `plan_free_expires_at` is TIMESTAMPTZ written as a bare date (07:00 Bangkok).
  `getPlanExpiryInfo` compares Bangkok calendar days, so that is harmless; no
  migration needed.
- `billing-dates.ts` is import-free so client pages can use it; `@/lib/billing`
  (server only: `next/headers`, `ioredis`) re-exports it. Same pattern as
  `wallet-thresholds.ts`.
- The cron takes all its dates from one anchor via `cronBillingDates()`
  (`src/app/api/cron/billing/dates.ts`, unit-tested). The route's own test covers
  only the Free and Commission alerts, so date arithmetic belongs in that module.
