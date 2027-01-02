# Design direction

Status: proposed direction, 2026-11-11. Nothing in this file is implemented
yet unless it says "today".

How the design files fit together:
- `PRODUCT.md` holds product truth: users, purpose, principles, WCAG 2.2 AA.
- `DESIGN.md` holds the design system **as the code has it today**, cleaned of
  drift.
- This file holds **where the design is going** and the decisions behind it.
- `docs/ui-audit.md` records what is wrong today, with evidence.
- `docs/ui-improvement-roadmap.md` is the order of work.

Verified facts and proposals are kept apart below. Proposals are marked
**Proposed**. Contrast ratios are WCAG 2.x values computed by script from the
hex values in `src/app/globals.css`.

## 1. The direction in one line

**"The Quiet Retreat":** Nature Luxury and Modern Hospitality, expressed as a
premium surface on conventional bones.

The brief asks for *Nature Luxury / Modern Hospitality*: premium but
approachable, warm, editorial, generous whitespace, real photography, and
subtle motion. The owner's standing preference (confirmed several times, most
recently 2026-11-05) is the simplest conventional pattern, Booking.com-style,
over novel layouts. These do not conflict:
- **Premium** lives in restraint and precision: real photographs, one green
  voice, a serif for names and prices, warm neutrals, and generous space.
- **Conventional** is the structure: pick dates first, choose one house or
  several, book, pay. Familiar placements, familiar controls, nothing to learn.
- **Not premium:** effects. Glass, gradients, parallax, heavy shadows, faux
  italics and decorative loops read as a template, and the brief rules them
  out.

## 2. Who we design for

These are confirmed in `PRODUCT.md`:
- **Guests:** Thai travellers, mostly on phones, often arriving from a LINE
  link to one homestay's `/[slug]`. They pay a deposit or the full amount by
  PromptPay and upload a slip.
- **Hosts:** owner-operators running the dashboard mostly on their phones,
  between other work.
- **Admins:** internal staff, English-only; mobile first since 2026-11-20
  (owner): they approve, settle and answer guests from a phone too.
- **Standard:** WCAG 2.2 AA everywhere.

## 3. Principles

1. **The place leads.** Real photos and real facts (houses, prices, reviews)
   come before claims and philosophy. The interface recedes.
2. **One voice for action.** Forest green marks what to do next, on every
   surface. Nothing else competes with it.
3. **Readable in daylight, in Thai.**
   - Text at 4.5:1 or better, and nothing under 12px.
   - No letter-spacing and no italics on Thai.
   - Inputs at 16px on phones.
4. **Flat and calm.** Borders and tonal layers for structure; shadow only on
   layers that float.
5. **Motion explains, never decorates.**
   - Under 300ms for UI.
   - Content is visible before JavaScript runs.
   - The OS reduced-motion setting is respected everywhere.
6. **Honest by default.**
   - No invented testimonials, numbers or badges.
   - Every claim maps to a real mechanism (slip verification, deposits, QR
     check-in, real reviews).
   - Peaksnature is the platform, not the accommodation provider.

## 4. Palette direction

**Today:**
- **The real palette:** `brand` #2F5D50 (Forest) plus the warm `earth-50…900`
  scale. Guest pages use `earth-*` 705 times and raw greys 38 times.
- **What drifts away from it:**
  - shadcn's `--primary`, a near-black #171717.
  - The host dashboard's cool greys: 489 `gray-*` uses, plus a hard-coded
    `bg-[#f8f9fa]`.
  - The admin's cool `section-alt` #F7F7F5.
  - A Tailwind blue on `/upload-slip`.

**Proposed:** adopt the brief's palette as the *roles* of the existing system,
then tune values. This is a value change, not a rebuild.

| Brief token | Proposed value | Today's equivalent | What the numbers say | Recommendation |
|---|---|---|---|---|
| Forest | #495B49 | `brand` #2F5D50 | Proposed: 7.30:1 with white. Today's: 7.49:1. The two greens differ by only 1.03:1. | **Keep #2F5D50** unless the owner wants the greyer, softer green. It is already called Forest, appears in 635 places, and passes AAA either way. If changed, it is one token (`--color-brand` plus its hover and 700 shades). |
| Warm Ivory | #F5F1E8 | `earth-50` #faf8f5 | Proposed is slightly deeper and yellower. It drops `earth-500` text to 3.84:1 (fails). `earth-600` keeps 5.26:1 and `earth-700` 7.10:1. | **Adopt as the guest page background, but only after** secondary text moves to `earth-600` or darker (roadmap phase 0). |
| Sand | #D8C9AE | `earth-200` #e0d5c8 | Very close. Forest text on proposed Sand is 4.48:1, just under AA. | **Use for dividers, borders and chips.** Not as a background for small Forest text. |
| Sage | #8C9A78 | none (new) | 2.66:1 as text on Ivory; 3.0:1 with white; Charcoal on Sage 3.98:1. | **Decorative accent only:** availability marks, map pins, illustration and tag tints. Never text, never actions. |
| Charcoal | #39372F | `earth-900` #3a2e27 | Near-identical depth: 11.92:1 on white, against 13.12:1 today. Proposed is more olive, today's is browner. | **Use for headings and text.** Choose between the two values by eye on real photos. |

**Proposed:** one colour system for all three surfaces.
- Map shadcn's semantic tokens to the palette: `--primary` to Forest,
  `--ring` to Forest, `--border` and `--input` to Sand and `earth-500`,
  `--muted-foreground` to `earth-600`.
- Replace raw `gray-*` with `earth-*`.
- Retire `section-alt`, the pink badge hex and the upload page's blue.
- Status colours come from admin's `StatusBadge` tones everywhere.

## 5. Typography direction

**Today:**
- **Display:** Playfair Display for Latin with Noto Serif Thai for Thai
  (`font-serif`). This works and stays.
- **Body:** the system UI stack. Because of `@theme inline`, Geist reaches
  only elements with an explicit `font-sans` class, so Thai body text renders
  in each OS's Thai face (Thonburi on macOS, verified in the browser).
- **Size:** 111 uses of 9–11px text.
- **Letter-spacing:** applied to Thai in dozens of places: 25–28 elements on
  `/[slug]/book` and 11–12 on `/`.
- **Italic:** Thai headings on `/` and in the booking card use `italic`.
  Noto Serif Thai has no italic face, so the browser fakes the slant.

**Proposed:**
- **Keep the serif pairing** for display, headlines, house names and prices.
  Never italicise Thai; emphasise with Forest colour instead.
- **Body font: decided 2026-11-15, option B with Anuphan** (thai + latin,
  variable). It replaces the half-applied Geist; the body names `font-sans`
  in `globals.css`. The options as weighed:
  - **A. Recommended:** make the system stack official. It is what renders
    today, costs no bytes, gives native-quality Thai on iOS and Android, and
    stops the half-applied Geist load.
  - **B.** Load a Latin + Thai sans pair through `next/font/google` (no new
    package). Pick a family with real Thai coverage, for consistent rendering
    across operating systems. This costs a font download on every first
    visit.
- **Floors:**
  - 12px for any text.
  - 14px for Thai running text, 16px in inputs.
  - Line-height at least 1.6 for Thai paragraphs.
- **Tracking and uppercase only on Latin.** Reuse the locale gate in
  `src/components/booking/booking-footer.tsx`. Latin numerals (the "01 ——" section
  marks) may stay tracked.

## 6. Imagery

**Today:**
- Real host photos on `/[slug]` and `/book`. Image optimization is
  deliberately off, with compression at upload (settled).
- The platform home `/` opens on `/hero-mountain.jpg`: since 2026-12-19 a sea
  of fog at sunrise between Thai-looking ridges, wildflowers in front (owner's
  pick, the photo of the approved home mock, `.impeccable/mocks/proto/img/fog.jpg`).
  Its source and licence are not recorded. Before that: snow peaks and a
  glacial river, which is not Thailand.

**Proposed:**
- **Only real Thai places.** Replace the home hero with a licensed Thai
  landscape or a host photo used with permission, and write alt text that
  describes it.
- **The Photo Scrim Rule:** text on a photo sits on a scrim that holds 4.5:1
  against the brightest photo a host might upload. Today, white house names
  over a pale photo are hard to read on `/book`.
- **Aspect ratios:** 4:3 for house photos and 4:5 for homestay cards on `/`,
  as today.

## 7. Motion direction

Grounded in Emil Kowalski's rules (`emil-design-eng`, `improve-animations`).

**Today:**
- `motion` 12.40.0 plus CSS keyframes.
- The OS reduced-motion setting is honoured only inside `/[slug]` (the only
  `RespectReducedMotion` wrapper) and in three booking components.
- `/` renders its hero heading, search and homestay cards at `opacity: 0`
  until JavaScript runs, and adds parallax, a scroll-linked fade of the live
  search box, and a scroll progress bar.
- Durations run up to 1.2s on the booking page.
- There are 72 `transition-all` and no motion tokens.

**Proposed:**
- **Purpose test.** Animate only to explain a change, show where something
  came from, or confirm an action. Hover effects stay small; nothing frequent
  animates for show.
- **Visible at rest.** Entrances may refine content that is already visible,
  never reveal it. This is the rule the owner set for `/[slug]` on
  2026-11-05, extended to every page.
- **Budgets:**
  - press feedback 100–160ms
  - menus and selects 150–250ms
  - dialogs and sheets 200–500ms
  - marketing reveals may run longer
- **Tokens** in `globals.css`:
  - `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`
  - `--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1)`
  - `--ease-drawer: cubic-bezier(0.32, 0.72, 0, 1)`
- **Properties:** animate only `transform` and `opacity`, and name them
  instead of `transition-all`.
- **Reduced motion everywhere:**
  - `RespectReducedMotion` at the root of every surface.
  - A `prefers-reduced-motion` rule for every keyframe (`hero-mist` and
    `warm-pulse` have none today).
  - Keep fades, drop movement.
- **Remove:** parallax, scroll-linked fades, the scroll progress bar, the
  hero mist loop, and hover lift on cards that are not links.
- **Settled exceptions:** none left on `/[slug]`. Its hero entrance, scroll
  cue, `SectionMark` rule, `SectionHeading` reveal and scroll unveils went
  with the 2026-12-20 redesign (§9).

## 8. Density by surface

| Surface | Impeccable mode | Density | What comes first |
|---|---|---|---|
| Platform home `/` | Persuade | airy | search, real homestays, provinces, how booking goes, real reviews, hosts |
| Homestay `/[slug]` | Persuade | comfortable | name, photos and booking card, houses, then the guest's checks in cards (settled order) |
| Booking `/[slug]/book` | Operate inside Persuade | comfortable, 44px targets | dates, house, price, status, payment |
| Host dashboard | Operate | compact, phone-first | today's work: check-ins, slips to verify, new bookings; analytics after |
| Admin | Operate | dense, mobile first (rows below 768px, tables from md) | queues and exceptions; English-only |

One design language across all of them: the same palette, type, radius,
buttons, inputs, badges and empty states. Only spacing and information
density change.

## 9. Settled decisions (ask before changing)

From earlier sessions with the owner:
- **`/[slug]` redesign (2026-12-20, owner's comps `Redesign-Slug-Page.png`
  and `Slug-Page-Mobile.png`, approved as an HTML mock first; replaces the
  2026-11-05 landing entry below where they differ):**
  - Order: name, verified badge, address and rating (a breadcrumb from lg);
    the photos (a 5-photo grid from lg, a carousel with thumbnails below);
    tagline, description (2-3 lines, read more), four facts (capacity and
    the first three amenities); the booking card beside them from lg. Then
    "เลือกบ้านพักของคุณ"; the amenities strip; the house rules in the same
    strip (one component); four cards in a row from xl (host,
    reviews summary, FAQ's first four, "ข้อมูลสำคัญก่อนเข้าพัก"); the map,
    full width, headed "ที่ที่คุณจะไป" over the homestay's name; check-in
    and policies (in full) as cards; the footer. No full-screen hero, no
    numbered chapters, no closing band. (Owner, 2026-12-21: rules moved up
    from beside the map, host before reviews, the map's topic.)
  - House cards: one design at every width (owner's crop): an inset photo
    (33%, 40% from xl) | name, "มี {n} หลัง" badge (rooms.quantity, never
    "ว่าง": the page knows no dates), guests, tonight's price, filled Pine
    "เลือกบ้านพัก" to `/book#house-<id>`. Three a row from lg, two from md,
    one on phones. Open houses first, the popular one leading, then
    cheapest tonight (owner, 2026-12-22; cheapest led for a few hours that
    day, so the first price may now be above the "from" price). `/book` leads
    with the same house and keeps the rest in the order they were added. The
    popular house is the most-booked one while it is open (`popularRoomId`,
    `data.ts`); its amber tag sits on the guests line, since beside the name it
    wrapped and made the card taller.
  - The booking card's dates and the phone bar's date field open `/book`'s
    date panel (`#date-panel`); `/book` reads no dates from a link. The
    comp's guests field is left out: nothing on `/book` takes it.
  - Headings are bold sans; white cards take `shadow-soft` (as on `/`).
    No scroll motion: everything is visible at rest.
  - Below lg a floating Pine Deep bar: price, "วันที่เข้าพัก / เลือกวันที่",
    a white จองเลย. The header names the place from the first paint; its
    Book button shows from lg once scrolled.
  - Footer on `/[slug]` and `/book`: the platform footer's design (Pine
    Deep, ridge, link columns), the homestay's own content (white-label):
    its section links (`/book`: back to the landing), the booking tools,
    policies and legal, contact.
  - The row of four as the comp draws it (owner, 2026-12-21): reviews are
    the score beside one guest's words (the quote opens the whole review),
    not a full review card; the host card has no "last booking" line; the
    stay times are bold.
  - Even cards (owner, 2026-12-21: "the data inside the cards is not
    equal"): the row stood at the before-stay card's height and the reviews
    card was 149px empty. Reviews add the guests' average per category
    (star-colour bars, one decimal, only categories someone rated); the
    host's record is two figures on Mist; "several houses in one booking"
    moved from the before-stay card to the houses' subtitle; four across
    from xl, two by two from md (at 1024 a card was ~225px wide). At 1280
    the largest gap is the FAQ's 29px.
  - Layout A of the four-card mock (owner, 2026-12-21,
    `.impeccable/mocks/proto/slug-cards.html`): the host centred, photo
    over name, contact as rows; reviews: score with stars, the category
    bars, the latest quote on Mist with initials, province and date; the
    FAQ's first answer open; the stay times in one box (two tiles once the
    card is 360px wide) and paying as three numbered steps (quick-only
    hosts get their own). One even column per card from xl, so a homestay
    without reviews or FAQ has no empty column; an odd last card spans
    both columns from md. Layout B (host and reviews as full-width bands)
    was not chosen.
  - Real-data mock (owner, 2026-12-22, `.impeccable/mocks/proto/slug-real.html`,
    built for phones too): the main photo shows clearly behind the top from
    lg, veiled only where text sits (`BACKDROP_VEIL`, sized so text passes AA
    over a black photo); the booking card says who gets the money and who
    confirms (quick-only hosts get their own line); the amenities strip starts
    after the three in the facts row and, with several houses, says
    "อาจแตกต่างกันในแต่ละบ้านพัก" (the page can't know what every house has);
    the quoted review shows up to four of the guest's photos, opening the
    viewer.
  - "อ่านเพิ่มเติม" and "ดูทั้งหมด" (owner, 2026-12-22, asked for the FAQ):
    from lg the description, both strips, the FAQ and the check-in details
    open in one dialog (`ReadMoreDialog`), as "all reviews" does; in place,
    the FAQ stretched its whole row of cards (498 → 595px at 1440) and the
    check-in text pushed the page down 338px. Below lg they still open in
    place. One rule for all of them, so the same words always do the same.
  - Photo viewer (owner, 2026-12-25, option A of
    `.impeccable/mocks/proto/photo-thumbs.html`): nothing sits on the photo.
    On Pine Deep, thumbnails are a strip under it (96×72, 80×60 on phones, a
    white frame on the current one); the arrows are beside it from sm and in a
    row with the count below it on phones, where the photo is full width. A
    phone on its side drops the strip. One viewer (`PhotoViewer`) for the
    homestay's photos, a house's photos, a guest's review photos, and
    `/book`'s house details, where it must not take phone Back: closing it
    would set off the page's leave warning. Under the phone's carousel, three
    tiles show photos 2 to 4 and the last counts the rest ("+22 รูป"); with
    fewer than four photos the row is left out. A side panel (B) and a grid of
    all photos first (C) were not chosen.
  - Copy that had to move: the host's check-in text card is now
    "รายละเอียดการเช็คอิน" / "Check-in details" (it shared
    "ข้อมูลสำคัญก่อนเข้าพัก" with the comp's card); the footer's policies
    link reads "นโยบายของที่พัก" under its "นโยบาย" column. The description
    clamps at three lines at every width (two let the fade hide the second).
  - Left out of the comps: the Peaksnature logo and เข้าสู่ระบบ (white-label;
    guests have no login), "รูปจริงจาก Gallery" and per-house feature chips
    (no such data).
- **`/[slug]` landing (2026-11-05; superseded where the 2026-12-20 redesign
  differs):**
  - Section order: Hero, Gallery, About, Amenities, Houses, Reviews, Host
    and Location, FAQ, House rules, Check-in, Policies, closing band. The
    FAQ moved before the fine print so the reading doesn't end on the
    no-refund line (owner, re-critique 2026-12-16; it came last before).
    Amenities and house rules became sections of their own, with bigger
    icons (owner, 2026-12-13; they sat side by side inside About).
  - Two heading tiers (owner, 2026-12-15, after the critique): Gallery,
    About, Houses, Reviews, Host and FAQ are numbered chapters (01-06);
    Amenities, House rules, Check-in and Policies are fine print, with a
    smaller heading (24/30px) and no "0N" mark. Their "show all" opens in
    place (was a dialog). About lists capacity and the address as plain
    lines, the address linking to the map.
  - Motion only on the hero entrance and scroll cue, `SectionMark`, and
    `SectionHeading`. Widened by the owner 2026-11-13: the hero name rises
    from a mask and its photo settles; photos (gallery, houses) unveil
    upward as they scroll in; the rating score and host figures count up;
    the rating stars pop in; the closing band's photo settles; the house
    link's arrow nudges on hover. All once, never looping, nothing on text
    blocks or buttons; off under reduced motion (`RevealScope`, `CountUp`
    in `src/components/booking/reveal.tsx`, CSS in `globals.css`).
  - Section headings are in place in the server HTML (owner, 2026-12-15,
    after the critique): only those below the fold wait under their mask,
    once the page has hydrated. They had sat hidden from the moment the
    page showed until hydration. The slide-up and the mark's line stay.
  - The verified badge shows only for verified hosts; "last booking" only
    within 30 days.
  - Blocked hosts, and a homestay with every house closed: the booking card
    and phone bar keep their layout with the controls off, and the button
    says "ไม่พร้อมรับจองชั่วคราว" (owner, 2026-12-22; an amber notice alone in
    the card looked broken). A blocked host's `/book` redirects to
    the landing (owner, 2026-12-02: on `/book` a guest could choose a house
    and "จองเลย" then did nothing).
  - Phones: 3 gallery tiles, then "Show all"; reviews in a swipe row; read
    more expands in place.
  - House rows stack on phones (3:2 photo over the details) and alternate
    photo and details from `md` (owner's pick 2026-11-11, reversing the
    2026-11-05 side-by-side phone layout).
- **`/book` redesign (2026-12-22, owner's comp; mock and plan approved):**
  replaces the one-house-first list, the house config dialog, the folded month
  grid, the date search bar, the desktop dock and the serif on this page.
  - A photo header (the host's `hero_image_url`) with the name and the address,
    left on the cards' edge; it scrolls away with the photo. A Mist sheet rises
    over it with three steps: วันเข้าพัก, บ้านพัก, ยืนยัน.
  - Two cards: the dates and the houses, side by side from lg. One calendar
    shows availability and picks the stay. Phones first got one field that
    opened it in a sheet; replaced 2026-12-24, see below. A tap after a full stay starts a new one. The month's name
    opens the 13 months in the days' own space, by year (owner, 2026-12-22;
    mock approved), in a house's own calendar too; the arrows stay.
  - Every house shows at every step, free ones first after dates; a full or
    closed one stays, greyed and tagged. Tapping a row chooses the house or
    lets it go, and only with a full stay. Its guests and add-ons are edited in
    place under it, with the normal-price group already chosen.
  - One next step, in the strip from md and the Pine Deep bar on phones
    (DESIGN.md, Navigation). "จองเลย" lives only there.
  - The page ends in "จองง่าย ใน 3 ขั้นตอน", worded for the host's booking mode,
    with the stay times and how cancelling works.
  - Checkout: the same steps, handlers and wording rules as before, in the new
    look: a summary card beside every step from lg, folded into one line on the
    details step below it. The done page's summary is the last card on phones.
  - `calendar_view` demand events now fire when a quarter of the calendar is on
    screen, or when the phone's sheet opens, so desktop counts start a new
    baseline on the day this ships.
- **"ปฏิทินบ้านพักว่าง" is the first card on `/book` (owner, 2026-12-24; mock
  B approved):** the redesign had dropped the old calendar's "which houses are
  free that night". The one calendar takes its name, is open on phones too, and
  a check-in tags every house ว่าง or จองแล้ว for that night. A second,
  look-only calendar above it (mock A) was turned down: it pushed the dates off
  the first screen and its taps picked nothing. On phones a tapped day brings
  the houses into view. `calendar_view` now counts phone guests who see the
  card without opening anything, so phone counts start a new baseline.
  Nights with only some houses free are filled amber-100, in the legend too
  (owner, 2026-12-31; mock A approved), not marked with a dot.
- **No cart on `/book` (2026-11-15, replaces the cart tile and cart
  dialog):** a chosen house shows on its own row, and "จองเลย"
  goes straight to the guest details with every chosen house.
- **Guest AI assistant on `/book` (owner, 2026-11-19):** only when the host's
  assistant is approved and on. Phones: an icon-only button at the left of
  the bar and a Pine underlined "ถามผู้ช่วยของที่พัก" link under the houses,
  both opening a bottom sheet. From 768px: an outline button (white, Line Strong border,
  Pine icon; owner 2026-11-19, so Pine stays the booking CTA's alone) in the
  bottom-right corner, above the summary strip, opening a
  non-modal 380px panel on the right, no scrim; it pushes the page from
  1024px. Applied dates ring the date panel once. Replies are plain text;
  dates go through the cart, and a suggested house is chosen on the page with
  its options open.
- **New dates and chosen houses:** a chosen house the stay no longer fits is
  removed (or cut to its free units) and named in a notice.
- **Image delete control:** the always-visible top-right X badge
  (`pointer-fine:` hover only on mouse).
- **Vocabulary:** บ้านพัก / House, never ห้องพัก / Room, in copy. Thai counts
  use หลัง.
- **Images:** image optimization stays off (`images.unoptimized`), with
  compression at upload.
- **Carts:** grouped into one card only on `/dashboard/bookings`.
- **`/admin`:** stays English-only.
- **`/admin` mobile first (owner, 2026-11-20; replaces the 2026-11-18
  sticky-column pick for phones):** below 768px every list is rows built from
  the same table markup (`src/components/admin/table-classes.ts`: the first
  cell shares its line with an amount, status or switch on the right; the
  rest take a line each); from md it is a table folded to fit without
  sideways scrolling. Phone targets are 44px. The phone menu stays a drawer,
  with the total waiting-work count on its button. Pending hosts keep
  Approve / Reject full width. Long page help folds into "How this
  works" on phones (`Explainer`).
- **`/admin/hosts` and `/admin/homestays` (owner, 2026-12-27; replaces the
  2026-11-20 Manage button):** the lists only say how each one stands and why
  (`src/app/admin/standing.ts`), at every width. A host row opens the host,
  where plan, rates, wallet and badge are edited in place, one at a time, beside
  their history. A homestay row keeps one control, its Online switch.
- **`/admin/bookings` (owner, 2026-12-27):** the same list, wording in
  `src/app/admin/bookings/standing.ts`. A row opens the booking, which an
  admin only reads: confirming, cancelling and the slip itself stay with the
  host. Houses booked together keep a row each, marked "Group". Dates held at
  checkout are a filter there, and releasing them asks first.

- **Guest pages palette (2026-11-13):** Mist Ridge (DESIGN.md "Mist Ridge"),
  guest pages only. `/[slug]` shipped first: hero name and tagline centred
  (owner, 2026-11-14; briefly low and left); gallery a 5-photo mosaic (3 tiles on phones) with "Show all" over the
  last tile; amenities and rules as their own sections (side by side in About
  until 2026-12-13); houses as white cards; host
  card and map in one section; check-in and policies side by side from lg;
  closing band over the host's hero photo; phone bar shows the "from" price
  beside the Book button. Header menu and language switcher unchanged.
- **Platform home `/` on Mist Ridge (2026-12-13, owner):** a class-only
  recolour like `/book` phase 2a, after the 2026-12-13 critique. The
  `LandingFooter` (also on `/legal`) is Pine Deep. From 768px the hero is
  70vh (was 85vh) and the list's top padding is trimmed, so the first cards
  show on a 1280×800 screen; phones keep 70svh. Menu and language switcher
  unchanged.
- **Platform home `/` redesign (2026-12-19, owner's comp
  `peaksnature-landing-page-redesign.png`, approved as an HTML mock first):**
  - Sections: hero with a left-aligned title, a white search panel (place +
    guests) and four trust lines; all homestays (four cards a row from lg);
    province tiles; "จองง่าย ใน 4 ขั้นตอน"; real guest reviews; one host
    banner with the device showcase; a new Pine Deep footer (four link
    columns, a faint ridge). The stats band, the "why" list and the host
    feature list are gone ("follow the mockup first, I will modify later").
  - Headings on `/` are bold sans (DESIGN.md Typography); `shadow-soft` and
    photo scrims are `/`-only exceptions (DESIGN.md Elevation, Don'ts).
  - What the data allows, not the comp's literal content: no date field
    (availability is per homestay and `/book` reads no dates from a link;
    a date search is its own booking-path plan); the list is "ที่พักทั้งหมด",
    not "ที่พักแนะนำ" (no featured flag); province tiles read "จ."/"จังหวัด"
    from the Thai address, ranked by homestay count, photo borrowed from a
    homestay there, hidden under two provinces; reviews are 4★+ with words,
    one per homestay, at most three, first name only, hidden with none.
  - Left out of the comp: the heart (no wishlist), บทความ (no articles),
    the newsletter and the social icons (no verified accounts), "ดูทั้งหมด"
    links, a separate เข้าสู่ระบบ pill (login stays in the host menu), the
    mountain logo (none exists). The hero photo stays until the owner gives one.
- **Header menus on the guest pages (2026-11-15):** the phone/tablet menu
  and the desktop dropdown hold the same booking tools on `/[slug]` and
  `/book`: check-in / check-out, change house / dates, write a review
  (`/book` adds "ดูรายละเอียดที่พัก" first and "ทำรายการจองต่อ"; the
  landing's phone menu keeps its Book pill). Since 2026-12-15 (owner, after
  the critique) the landing's phone/tablet menu leads with its section links,
  the same six chapters as its xl header row (Amenities swapped for Host),
  and the booking tools sit in the smaller list under Book. Location and
  Policies are reached from About's address and the houses' cancellation
  line. The language switcher on `/`, `/[slug]` and `/book` is a "TH / EN"
  text button, one tap to switch (owner, 2026-12-15; flag emoji before).
  The landing's xl booking menu is named "การจองของฉัน" / "My booking";
  `/book` says it too from md (2026-12-22). The landing's header links have their own labels
  (`landing.nav`): Thai as the section titles, English short (Photos, About,
  Houses, Reviews, Host, FAQ), so both fit the 1280px row.
- **Phone menu panel (2026-12-27, owner, approved as a mock first):** on every
  guest and info page the full-screen centred list became a white panel that
  drops over the header, as tall as its list, the page dimmed behind it. Same
  links and words as before. `/`: guest links, then the host links lighter
  under a line. `/[slug]`: sections, the booking tools under "การจองของฉัน",
  Book at the bottom. `/book` and the pages after booking: the homestay's
  page, then the same tools. Tablets get it as a 400px column at the right.
- **Pine on `/[slug]` (2026-12-15, after the critique):** filled Pine is the
  booking action only. The host's phone is an outline pill like the chat;
  review cards show an ink score with a Star star and initials on Mist 2;
  so does the host's photo fallback, and the last-booking dot is Ink 2
  (re-critique 2026-12-16);
  impression chips are plain text. Unmatched house rules get the ban icon
  (owner: every unmatched rule; a host can pick another).
- **Type on `/[slug]` (2026-12-15, after the critique):** the About
  description is the reading sans as a lead (18 → 20px), no longer serif
  (owner). The guest pages' px steps (13/15/17/22/26/28/34/84) are documented
  in DESIGN.md rather than snapped to Tailwind (owner). Italic and
  letter-spacing on host text follow its script (`hasThai`), not the page
  language: an untranslated Thai tagline or name stays upright and unspaced
  on the English page.
- **Host card chat and closed notice (2026-12-15, after the critique):** the
  chat button is Messenger, built from the Facebook page (2026-11-14); a host
  with no usable Facebook page gets a LINE pill from the LINE ID instead,
  only when it points at line.me or lin.ee (owner). The closed-booking notice
  stays "ไม่พร้อมรับจองชั่วคราว" with no next step (owner): sending guests
  to the host while the host owes the platform invites off-platform bookings.
  A house without photos shows a fog house icon in its frame from md.
- **Fine print in one column (2026-12-15, final polish):** check-in, then
  policies, stacked in the FAQ's centred 820px reading column at every width.
  House rules joined the column on 2026-12-16 (re-critique F20: they sat
  166px left of it), two to a row from sm.
  Side by side from lg (Mist Ridge, 2026-11-13), the clamped check-in sat
  beside the policies shown in full and left an ~860px hole (owner).
- **Copy round (2026-12-16, re-critique, owner's wording):** the hero adds
  a pin and the province under the tagline ("จังหวัดเชียงใหม่" / "Chiang
  Mai, Thailand"), read only from a "จ."/"จังหวัด" in the host's Thai
  address (`provinceFromAddress`; none, no line). From 768 to 1279px the
  scrolled header shows the phone bar's price beside Book; not from xl,
  where the section links fill the row. Facts above the houses: the
  payment line says the money goes straight to the host's account; "several
  houses in one booking" with 2+ open houses; at 0 cancellation days, "to
  cancel or ask for a refund, contact the host" (checkout keeps its own
  line). English UI copy is sentence case.
- **Harden round (2026-12-16, re-critique F7/F2/F14/F15):** on `/[slug]`,
  phone Back closes the open photo viewer or reviews dialog, the top one
  first, before it leaves the page (`useBackToClose`). The map shows only a
  Google Maps embed link; any other saved link shows no map card, and the
  dashboard warns the host. Review stars never round up (4.5–4.9 show 4½).
  Each score is read with its scale ("4.1 จาก 5"); the sr-only text sits in a
  positioned wrapper, or the phone swipe row widens the page (owner).

- **`/book` checkout harden round (2026-12-16, /book critique F1/F2/F4/F9/F28/F31,
  owner):** while the checkout is open the site header is hidden, and the
  checkout (and its busy card) starts at the top of the screen. It is
  `aria-modal`, and the footer leaves the tab order. A slip that passed but
  whose booking was not saved (a failure, or the house taken first) ends on a
  "payment received" page with no retry, no new dates, no timer and no Back:
  the explanation, the transfer reference and the host's Messenger and phone.
  It promises no refund. A duplicate slip stays on screen, with a host contact
  line under the alert, and the pending done page has one too. The "save the
  QR" payment step shows on touch screens (`pointer-fine:hidden`), so iPads
  keep it.
- **`/book` clarify round (2026-12-16, /book critique F3/F5/F7/F8/F10/F15/
  F16/F21/F25/F26/F27/F34/F35, owner's wording):** reopened F10: the rate
  table's base row is "ราคาปกติ" / "Standard rate", and the season covering
  today (the one the house card prices by) is tagged "ใช้อยู่ตอนนี้" / "In
  effect now"; the card keeps "ราคา". Reopened F25: /book's closing
  band always says how cancelling works; at 0 days it carries the homestay
  page's "contact the host" line. Houses full for the chosen stay stay in the
  list, tagged, each with "ดูวันว่างและราคา". The checkout header leads with
  dates · nights · house (homestay name in front only from 768px); the same
  line sits under the amount to transfer, the details form shows the house
  and the total, and a note under "ยืนยันและชำระ" says the house is held
  for 10 minutes. The PromptPay name is labelled "เจ้าของที่พัก" (it is the
  host's profile name, not checked against the account). The done page's
  "กลับหน้าที่พัก" opens `/[slug]` and forgets the tab's saved stay.
- **`/book` layout round (2026-12-16, /book critique F14/F11/F22/F30,
  owner; the grid it describes went with the redesign of 2026-12-22):** reopened F14: below 768px the month availability grid starts
  folded under its heading before dates too ("ดูปฏิทินว่างทั้งเดือน" opens
  it), so the houses follow the date search; from 768px it shows until a full
  stay is chosen, and a full stay folds it at every width (2026-11-17). The
  fold is CSS (`max-md:hidden`), so the server HTML is folded. Phone
  `calendar_view` demand events now count only guests who open the grid. The
  houses and calendar headings on /book have no entrance: in place from the
  first paint. A chosen house says "เลือกแล้ว" once (its line and Pine
  outline), not on the photo. Grid days are 44px on phones (the calendar's
  padding moves to the card, as in the date picker).
- **`/book` polish round (2026-12-16, /book critique F6/F12/F13/F17-F20/
  F23/F24/F29/F33):** จองเลย is the one filled Pine button once a house is
  chosen. Guest dialog buttons share one
  pill (`pill-classes.ts`: 15px medium, 48px, no shadow, colour transition).
    Partly booked grid days carry a small amber dot, in the legend too. Thai
  headings on /book are not tracked; the grid card has no shadow at rest;
  dialog descriptions are Ink 2; the AI panel's notes are 14px; the popular
  tag is amber-100/amber-800; "EN" over the hero photo is full white.
- **Mist Ridge on the pages /book links to (2026-12-16, /book critique F32,
  owner approved all four pieces):** `/[slug]/change-booking`,
  `/[slug]/check-in-out` and `/[slug]/reviews` (shells, lookup form, booking
  card, change-dates and cancel flows, check-in/out steps, review form) take
  the /book phase-2a mapping: earth to ink/line/mist, brand to pine; amber
  and red stay for status. Colours only: button sizes stay (owner). Fields
  get Ink 3 placeholders and dialog descriptions Ink 2. The shared
  `ui/calendar` is untouched (the dashboard uses it too).
- **The guest pages after booking, redesigned (2026-12-24, owner approved the
  mock `.impeccable/mocks/proto/guest-tools.html`; replaces "colours only"
  above):** those three pages and `/upload-slip/[sessionId]` share one shell
  (photo header with the homestay's name, mist sheet, white 14px cards, one
  pine button per screen). Steps, payments and rules are unchanged. The
  guest's slip QR carries the homestay's slug (`?h=`) so the phone page can
  name it; hosts' own slip links have none and get the plain header.
- **`/about` in the home page's look (2026-12-24, owner approved the mock
  `.impeccable/mocks/proto/about.html`):** the home header (its section links
  go to `/#…`), the hero photo (`HeroBackdrop`, shared with `/`), Mist, a Pine
  Deep mission panel, two white cards (travelers, hosts) with one pine button
  between them, and `LandingFooter`. The text is unchanged except six headings
  the Thai page showed in English; "Discover Nature. Stay Local." stays
  English as the slogan.
- **`/trust-safety` and `/host-guidelines` in the same look (2026-12-24, owner
  approved the mock `.impeccable/mocks/proto/info.html`):** one shell for the
  three pages (`src/components/landing/info-page.tsx`). Trust topics are rows
  (heading left, details right from lg); the ten guidelines are two columns
  from lg, numbered by the list. The subtitles that repeated the titles are
  gone. `LandingFooter` links `/host-guidelines`, since the grey
  `PlatformFooter`, its only way in, is deleted.
- **`/legal`, `/recommender`, not-found and error pages (2026-12-24, owner
  approved the mock `.impeccable/mocks/proto/rest.html`):** the first two use
  `InfoPage`. `/legal` has a list of contents (beside the text from lg) and
  says on the English page that the policies are in Thai; its section ids are
  linked from the footer, sign-up and checkout, so they stay. `/recommender`
  puts the phone search first and the results in the place of how it works;
  paid and pending are named in words, never by colour alone. A wrong address
  gets `NotFoundPage` (header, photo filling the page, footer). An error gets
  `GuestErrorView`: one card, no header, photo or footer, since those may be
  what failed. The dashboard and admin keep `ErrorView`.
- **Host chapter on `/` (2027-01-02, owner approved the mock
  `.impeccable/mocks/proto/home-hosts.html`):** the one banner became a chapter
  on white, still last on the page: the banner, what a host gets (three groups,
  each with a drawn example, marked as examples), an AI line, four steps with
  the free 3 months as a bar, the two plans, and a second sign-up button. No
  platform prices. Replaces "the host feature list is gone" (2026-12-19 comp).

From this session (2026-11-11):
- North Star "The Quiet Retreat".
- The brief's colour names for the existing palette.
- Flat, calm surfaces.
- WCAG 2.2 AA.
- Guests are Thai and mostly on phones; hosts are mostly on phones.

## 10. Open decisions for the owner

1. **Brand green.** Keep #2F5D50 (recommended) or move to #495B49.
2. **Guest page background.** `earth-50` #faf8f5 or the proposed Warm Ivory
   #F5F1E8. The proposed value comes after the text-contrast fix.
3. **Sage.** Confirm its role as a decorative accent only.
4. ~~**Body font.**~~ Closed 2026-11-15: Anuphan (option B, a Latin + Thai
   web font) for body and UI text, site-wide.
5. **Home hero image.** Which real Thai photo, and with whose permission.
   Photo picked 2026-12-19 (owner: the mock's sea of fog); the permission
   (source, licence) is still the owner's to confirm.
6. ~~**Cart badge pulse.**~~ Closed 2026-11-15: the booking page has no cart,
   so no badge and no pulse.
7. ~~**Platform home order.**~~ Closed 2026-12-19: the owner's comp sets the
   order (§9, platform home redesign).
8. **Host dashboard home.** Today's work first, analytics second (proposed in
   the audit). **Settled 2026-11-17 (owner):** a "งานวันนี้" row (needs action,
   check-ins today, check-outs today) above the tabs; recent bookings before the
   charts.
