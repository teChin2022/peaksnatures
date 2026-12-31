# Adult and child counters (แยกผู้ใหญ่และเด็ก): build plan

Written 2026-12-31. Status: **approved and built on `dev` the same day, not live**. The
screens are approved (artifact "Adults and children counters"). The database file has never
been run: there is no local database. Section 8 has the order for going live.

## 1. What changes for people

**Host.** One new row, แยกผู้ใหญ่และเด็ก, at the top of ราคาตามจำนวนผู้เข้าพัก in
บ้านพัก. It is set per house and is off at first. When it is on, the host sets the most
people, how many are included in the house price, and for each type the most, the extra
price per night and the age.

**Guest.** In a house with the switch on, the guest sees ผู้ใหญ่ / เด็กโต / เด็กเล็ก with
− and +. The price follows each tap.

**What stays the same.** A house with the switch off works exactly as today, in all three
of today's ways (one counter, counter with tick boxes, pick one from a list). No host sees
a change until they turn it on.

## 2. Rules (approved)

1. เด็กเล็ก counts toward the house maximum.
2. The places included in the house price fill with adults first, then เด็กโต, then เด็กเล็ก.
3. A house with old price groups must enter the extra prices before it can save. ฿0 is allowed.

Example: ฿1,800 a night, 2 people included, 2 nights. Extra per night: adult ฿300, เด็กโต ฿150, เด็กเล็ก free.

| ผู้ใหญ่ | เด็กโต | เด็กเล็ก | Extra per night | Total |
|---|---|---|---|---|
| 1 | 0 | 1 | ฿0 | ฿3,600 |
| 1 | 1 | 1 | ฿0 | ฿3,600 |
| 2 | 2 | 1 | ฿300 | ฿4,200 |
| 3 | 2 | 1 | ฿600 | ฿4,800 |

These four rows become the first tests.

## 3. Fixed first: wrong guest number (live until this is deployed)

When a guest ticks an extra group, the page sends the total and the server adds the group
again. 2 people + ผู้ใหญ่ 3 shows 5 and saves 8. The price is right; the number the host
sees is wrong. The tick boxes stay after this feature, so they need this fix anyway, and it
touches the same files. It goes first, as its own change. Bookings already saved with a
wrong number are not corrected.

## 4. Database: one new file, `090_guest_types.sql`

Ten new columns on `rooms`. No new table and no new permission rule.

```sql
ALTER TABLE rooms
  ADD COLUMN guest_types_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN included_guests     INTEGER,
  ADD COLUMN adult_max           INTEGER,
  ADD COLUMN adult_extra_price   INTEGER,
  ADD COLUMN child_max           INTEGER,  -- NULL: children not accepted
  ADD COLUMN child_max_age       INTEGER,
  ADD COLUMN child_extra_price   INTEGER,
  ADD COLUMN infant_max          INTEGER,  -- NULL: one child type only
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
```

- Empty columns pass the first check (in SQL an unknown answer passes), so every house of today is valid.
- The house maximum stays `max_guests`. The new form and ข้อมูลบ้าน edit the same number.
- If the host later lowers the maximum, the limits are cut to fit when they are read. A save in ข้อมูลบ้าน never fails because of the counters.
- **Who can access it.** Unchanged. Anyone can read `rooms` (the page needs it); a host writes only their own houses; staff only as migration 081 allows. The new columns are prices and limits the guest sees anyway.
- **Undo.** Deploy the old code first, then drop the ten columns. The counter settings are lost; bookings keep their numbers and text.

**Bookings need no new column.** `num_guests` holds the total, `guest_pricing_label` holds
"ผู้ใหญ่ 2 เด็กโต 2 เด็กเล็ก 1", and `guest_pricing_surcharge` holds the extra per night.
Emails, LINE, SMS, the host's booking page, date changes and both database booking functions
already read these.

## 5. Rules on the server

The server reads the switch and the prices from the database and never trusts the browser for them.

| What arrives | What the server does |
|---|---|
| Counts, switch on | Works out the total, extra price and text from the counts |
| Counts over a limit, no slip (quick booking) | Refuses with a clear message |
| Counts over a limit, slip attached | Saves the booking as รอตรวจสอบ for the host. It does not refuse, because the guest may have paid |
| No counts, switch on (page opened before the host turned it on) | Counts everyone as an adult and ignores old groups |
| Counts, switch off (page opened before the host turned it off) | Uses the total only, as today |

If the price changed while the guest was paying, the slip no longer matches and the booking
is saved as รอตรวจสอบ. That already happens today with any price change.

## 6. Work, in order

Each step ends with its tests, `npx tsc --noEmit` and lint.

**Step 1. The guest number fix** (section 3).
`src/lib/booking-request.ts` and its tests, both booking routes' tests, and
`src/lib/booking-draft.ts`, which saves and cuts the same number.

**Step 2. Database file and shared rules.**
- `supabase/migrations/090_guest_types.sql` and `supabase/tests/090_guest_types.sql` (checks per role for the owner to run)
- `src/types/database.ts`: the ten columns
- `src/lib/guest-pricing.ts`: one place for limits, extra price and text, used by the page, both routes and the host's table

**Step 3. Server.**
- `src/app/api/bookings/route.ts` (one house) and `src/lib/booking-pricing.ts` + `src/app/api/bookings/group/route.ts` (several houses). These are two copies of the price logic today; both change and both get the same tests.
- `src/lib/booking-request.ts`: sends the counts

**Step 4. Guest page.**
- `src/components/booking/house-options.tsx`: the counters, as drawn
- `booking-cart-context.tsx`, `house-row.tsx`, `rooms-section.tsx`, `booking-section.tsx`: price, summary text, opening the choices when the house is chosen
- Saved choices: `src/lib/booking-session-store.ts`, `src/lib/booking-draft.ts`, `src/app/api/bookings/draft/route.ts`. A choice saved before this feature still opens. If a saved party no longer fits, the guest returns to step 1 to choose again.

**Step 5. Host page.**
- `src/app/dashboard/rooms/houses.ts`, `house-forms.tsx`, `page.tsx`: the row, the form, the error messages, the live price table, and old groups dimmed with "เก็บไว้ ลูกค้าไม่เห็น". Saving clears the guest page's stored copy, as other prices do.
- `copy-dialog.tsx`: while the switch is on, ราคาตามจำนวนผู้เข้าพัก is not offered for copying. Otherwise it would copy the hidden old groups. The counters are offered in its place (added later the same day): each house keeps its own maximum, limits above it are cut to fit, and its old groups are kept but hidden.
- `src/app/dashboard/team/action-words.ts`: the staff activity line

**Step 6. AI assistant.**
`src/app/api/guest-ai/route.ts` and `src/lib/guest-ai/page-facts.ts`: tell it the new prices
and limits, and hide the old groups while the switch is on. Without this it would quote
prices the guest cannot choose.

**Step 7. Words.** Thai as in the mock-up, in `messages/th.json`. English in
`messages/en.json`: Adults, Children, Older children, Young children.

## 7. Tests

- **Prices and limits:** the four rows above, each limit, no children, one child type, all included, a lowered house maximum.
- **Both booking routes:** every row of the table in section 5, for one house and for several.
- **Today's three ways:** the existing tests must pass unchanged, apart from the number fixed in step 1.
- **Saved choices:** old ones without counts, and new ones that no longer fit.
- **Host form:** each error, on and off keeps the old groups and the numbers.
- **AI assistant:** quotes the new prices and not the hidden groups.
- **Browser test:** choose counts, reach payment, check what is sent. The test page is changed inside the browser only, so no real house is touched.
- **Look:** phone and computer sizes compared with the mock-up.
- **pgTAP is owed:** there is no local database, so the database file cannot be run before the owner runs it.

## 8. Going live

1. The owner runs `090_guest_types.sql` in the Supabase SQL editor, then `supabase/tests/090_guest_types.sql`. Every row should say PASS.
2. Deploy the code. **Never the other way round:** the booking routes read the new columns by name, so without them every booking would fail. The database file is safe with today's code.
3. Turn the switch on for one house, make one real booking, and check the price, the number and the email.

## 9. Not included

- Counts of children in reports. They are saved as text only; a report needs new booking columns.
- Host quick booking (จองด่วน), which keeps one number.
- Host-named types or more than three types.
- Changing the party when a guest changes dates. The extra per night is kept, as today.
- The host manual PDF, which will be out of date for this page.

## 10. Remaining risks

- **Price logic in two places.** The one-house route and the several-house route each have a copy. The same tests run on both to catch a difference. Merging them is a separate job.
- **Changing the switch while a guest is paying** can send a booking to รอตรวจสอบ. The host checks it by hand; the booking is not lost.
- **Checking ages** is up to the host at check-in. The guest only picks numbers.
