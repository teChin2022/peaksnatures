---
name: Peaksnature
description: Direct booking for nature homestays in Thailand. "Discover Nature. Stay Local."
colors:
  brand: "#2F5D50"
  brand-hover: "#264A40"
  brand-700: "#1E3D34"
  brand-100: "#D4E0DC"
  brand-50: "#EEF3F1"
  earth-50: "#faf8f5"
  earth-100: "#f0ebe4"
  earth-200: "#e0d5c8"
  earth-300: "#c9b9a6"
  earth-400: "#a89279"
  earth-500: "#8d7560"
  earth-600: "#75604e"
  earth-700: "#5f4d40"
  earth-800: "#4a3b32"
  earth-900: "#3a2e27"
  surface: "#ffffff"
  section-alt: "#F7F7F5"
  destructive: "oklch(0.577 0.245 27.325)"
  amber-50: "oklch(0.987 0.022 95.277)"
  amber-700: "oklch(0.555 0.163 48.998)"
  # Mist Ridge (guest pages only: /, /[slug], /[slug]/book, /[slug]/change-booking, /[slug]/check-in-out, /[slug]/reviews, /upload-slip). Dashboard and admin keep brand/earth.
  mist: "#F3F4F1"
  mist-2: "#E9ECE7"
  pine-mist: "#E3EAE5"
  ink: "#17201D"
  ink-2: "#4D5752"
  ink-3: "#5A6460"
  line: "#D9DDD6"
  line-strong: "#8A948F"
  pine: "#1F3A33"
  pine-hover: "#2A4B42"
  pine-deep: "#132622"
  fog: "#B9C4BD"
  dawn: "#B8935A"
  star: "#8A6A2F"
typography:
  display:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "4.5rem"
    fontWeight: 400
    lineHeight: 1.25
  headline:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "2.25rem"
    fontWeight: 400
    lineHeight: 1.25
  title:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.333
  price:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "1.875rem"
    fontWeight: 400
    lineHeight: 1.2
    fontFeature: "\"tnum\""
  body:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.625
  body-sm:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.625
  label:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
  caption:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.333
  # Mist Ridge step: the /[slug] About description, 18px on phones
  lead:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 400
    lineHeight: 1.625
  # Mist Ridge step: the /[slug] rating score from md
  figure:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "5.25rem"
    fontWeight: 400
    lineHeight: 0.9
  # Mist Ridge step: /[slug] house cards from md
  house-name:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "2.125rem"
    fontWeight: 400
    lineHeight: 1.3
  # Mist Ridge step: /[slug] house cards on phones
  house-name-sm:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "1.75rem"
    fontWeight: 400
    lineHeight: 1.3
  # Mist Ridge step: /[slug] host card
  host-name:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "1.625rem"
    fontWeight: 400
    lineHeight: 1.375
  # Mist Ridge step: footer homestay name
  name-sm:
    fontFamily: "Playfair Display, Noto Serif Thai, serif"
    fontSize: "1.375rem"
    fontWeight: 400
    lineHeight: 1.375
  # Mist Ridge step: FAQ questions, checkout section titles, closing-band button
  ui-lg:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
  # Mist Ridge step: guest-page buttons, links, list rows
  ui:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 500
    lineHeight: 1.5
  # Mist Ridge step: guest-page chips, price label, helper lines
  meta:
    fontFamily: "Anuphan, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  2xl: "18px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "6": "24px"
  "8": "32px"
  "12": "48px"
  "14": "56px"
  "20": "80px"
  "28": "112px"
components:
  button-primary:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.surface}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 32px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.brand-hover}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.earth-800}"
    typography: "{typography.label}"
    rounded: "{rounded.full}"
    padding: "0 24px"
    height: "48px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.earth-900}"
    typography: "{typography.body}"
    rounded: "{rounded.xl}"
    padding: "14px"
    height: "48px"
  chip:
    backgroundColor: "{colors.earth-200}"
    textColor: "{colors.earth-700}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
    padding: "2px 10px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.2xl}"
    padding: "20px"
  badge-confirmed:
    backgroundColor: "{colors.brand-50}"
    textColor: "{colors.brand}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
  badge-pending:
    backgroundColor: "{colors.amber-50}"
    textColor: "{colors.amber-700}"
    typography: "{typography.caption}"
    rounded: "{rounded.full}"
---

<!--
  Status (2026-11-11): records the system the code already uses, with its drift
  removed. Where the code does one thing two ways, the dominant, accessible,
  on-brief way is normative here and the other is a Don't. Where a value in use
  fails WCAG 2.2 AA (PRODUCT.md), the nearest existing token that passes is
  normative. The proposed Warm Ivory / Sand / Sage / Forest / Charcoal values are
  NOT in this file yet: they live in docs/design-direction.md and arrive through
  docs/ui-improvement-roadmap.md. Re-run `/impeccable document` after that ships.
  Source of truth for values: src/app/globals.css.
-->

# Design System: Peaksnature

## Overview

**Creative North Star: "The Quiet Retreat"**

Peaksnature sells a feeling the guest already has in mind: mist over a valley,
a house with nobody else around, a morning that asks nothing of you. The
interface earns trust by getting out of the way. Real photographs of real
houses lead; warm ivory and sand surfaces hold them; one deep forest green
speaks for every action. Names of places and prices are set in a serif, the
way a good guesthouse letters its sign. Everything a guest reads or taps is
plain, legible and familiar.

The system is premium but approachable, and conventional on purpose: the
owner wants Booking.com-simple structure, done with care, not novel layouts.
Ambition shows as restraint and precision. Guest pages are airy; the host
dashboard and admin use the same palette and type at a denser, scannable
rhythm. Surfaces are flat at rest; depth comes from tonal layers and fine
borders, and shadow is reserved for things that float. Motion explains a
change or draws a line; it never decorates.

Confirmed rejections (the owner's brief): generic AI-generated SaaS looks,
gradients, glassmorphism, unnecessary shadows, excessively rounded cards,
black buttons as the default, low-contrast text, decorative motion, and
decoration that gets in the way of booking.

**Key Characteristics:**
- Real photography first; the interface recedes.
- One voice for action: Forest green, never black, never a gradient.
- Warm neutrals only (the `earth-*` scale); text dark enough to read in daylight.
- Serif for place names, headings and prices; system sans for reading and tapping.
- Flat at rest; borders and tonal layers for structure; shadow only when floating.
- Thai-first: no letter-spacing, no faux italics, no text under 12px.
- Phone-first for guests and hosts alike.

## Colors

A warm, earthy palette: one deep green against ivory, sand and teak-brown
neutrals. Contrast ratios below are WCAG 2.x, computed against the stated
surface.

### Primary
- **Forest** (`brand`, #2F5D50): every primary action (Book, Select this
  house, Done, Continue), selected states (chosen dates, chosen tier),
  links, focus rings and chart series. 7.49:1 on white; white text on Forest
  is 7.49:1.
- **Forest Hover** (`brand-hover`, #264A40): hover and pressed state of
  Forest fills. 9.83:1 with white.
- **Forest Deep** (`brand-700`, #1E3D34): the darkest green, for text on
  Forest tints. 11.85:1 with white.
- **Forest Mist** (`brand-50`, #EEF3F1) and **Forest Pale** (`brand-100`,
  #D4E0DC): selected-row and confirmed-badge fills, the date-range band.
  Forest text on Forest Mist is 6.68:1.

### Mist Ridge (guest pages)

Owner's pick, 2026-11-13, from the `/[slug]` and `/book` prototypes
(`.impeccable/mocks/proto/`); the platform home `/` joined on 2026-12-13
(owner), and the guest's change-booking, check-in-out and reviews pages on
2026-12-16 (owner, /book critique F32; colours only), then in full with the
slip upload page on 2026-12-24 (owner, from `guest-tools.html`; classes in
`src/components/booking/tool-classes.ts`); `/about`, `/trust-safety` and
`/host-guidelines` joined the same day (owner, from `about.html` and
`info.html`; shell in `src/components/landing/info-page.tsx`), then `/legal`,
`/recommender`, not-found and the guest error pages (`rest.html`). Applies to these pages only; `brand` and `earth-*` stay for
the host dashboard and admin.

- **Mist** `#F3F4F1` page background; **Paper** white for cards; **Pine Mist**
  `#E3EAE5` for the reviews band.
- **Ink** `#17201D` text (15.09:1 on Mist), **Ink 2** `#4D5752` secondary
  (6.79:1), **Ink 3** `#5A6460` small labels. Never lighter for text.
- **Pine** `#1F3A33` is the one action colour (white on Pine 12.27:1), hover
  **Pine Hover**; **Pine Deep** `#132622` for the footer and dark bands.
- **Fog** `#B9C4BD`: secondary text and links on Pine Deep (8.81:1), as in
  both footers; white for anything that must stand out there.
- **Line** `#D9DDD6` dividers; **Line Strong** `#8A948F` secondary-button
  borders.
- **Star** `#8A6A2F` rating stars. **Dawn** `#B8935A` is decorative only.
- Shapes: cards 20px, tiles 16px, every button a pill. `/[slug]` since the
  2026-12-20 redesign: cards and photo grids 14px, its bottom bar 18px with
  a 12px white จองเลย (the comp's). Secondary buttons are
  a Line Strong outline on transparent; over a photo the primary turns white
  with Pine Deep text.

### Neutral
- **Warm Ivory** (`earth-50`, #faf8f5): the page background on guest
  surfaces.
- **Linen** (`earth-100`, #f0ebe4): the tonal layer for insets, empty
  panels and "today" in calendars.
- **Sand** (`earth-200`, #e0d5c8): dividers, card borders, chip fill. Not a
  text colour, and not enough on its own to outline an input (1.45:1).
- **Driftwood** (`earth-300`, #c9b9a6) and **Clay** (`earth-400`, #a89279):
  decorative lines and icons only (1.91:1 and
  2.98:1 on white: never text). On the dark Charcoal band, `earth-300` is the
  lightest-coloured *text* that passes (6.86:1).
- **Bark Light** (`earth-500`, #8d7560): input borders (4.33:1, above the
  3:1 a control boundary needs) and large text only. It fails as body text
  (4.33:1 on white, 4.09:1 on Warm Ivory).
- **Bark** (`earth-600`, #75604e): secondary text, captions, meta. The
  lightest text colour that passes AA on every light surface: 5.93:1 on
  white, 5.60:1 on Warm Ivory, 5.00:1 on Linen.
- **Teak** (`earth-700`, #5f4d40): body copy, chip text (5.54:1 on Sand).
- **Teak Deep** (`earth-800`, #4a3b32): strong text, secondary button text.
- **Charcoal** (`earth-900`, #3a2e27): headings, primary text, and the dark
  closing band and footer. 13.12:1 on white.
- **Surface** (#ffffff): cards, inputs, dialogs, sheets.
- **Stone** (`section-alt`, #F7F7F5): today's admin background. It is the one
  cool neutral in a warm system; keep it to admin until the tokens are
  unified (roadmap phase 0).

### Status
- **Confirmed / success:** Forest on Forest Mist.
- **Pending / warning:** `amber-700` on `amber-50` (4.87:1). For body text in
  a warning banner use `amber-800` (6.88:1).
- **Cancelled / error:** shadcn `destructive` (#e7000b, 4.76:1 on white) for
  text and borders; `red-700` on `red-50` (5.88:1) for banners.

### Named Rules
**The One Voice Rule.** Forest is the only colour for primary actions and
selection. Never the shadcn default `Button` (its `--primary` is near-black
#171717), never a gradient, never a second accent for the same job.

**The Readable Earth Rule.** Text on light surfaces is `earth-600` or darker.
`earth-300` and `earth-400` are lines and decoration; `earth-500` is borders
and large text.

**The Photo Scrim Rule.** Text over a photograph sits on a scrim strong
enough to give 4.5:1 against the brightest photo a host might upload, not
just the demo photo.

## Typography

**Display Font:** Playfair Display for Latin, with Noto Serif Thai for Thai
(`font-serif`; Noto Serif Thai is loaded at 400 and 700 only).
**Body Font:** Anuphan for Thai and Latin (`font-sans`, the variable font
from `next/font/google`, subsets `thai` and `latin`, weights 100–700), with
the system UI stack behind it as the fallback. Owner's pick, 2026-11-15
(design-direction §10.4, option B): the same loopless Thai on every phone,
where the OS stack gave Thonburi on Apple and Noto Sans Thai on Android.
**Mono:** Geist Mono (loaded; not part of the visible system).

**Character:** a quiet serif for the names of places and prices, against a
plain, modern loopless sans that reads well in Thai on any phone.

The body sets `font-sans` in `globals.css` (`@layer base`): the `next/font`
variables (`--font-anuphan` and the rest) are set on `<body>` in
`src/app/layout.tsx`, so `html`'s default font cannot resolve them, and
without that rule the page falls back to the system stack (why Geist never
showed). Anuphan's
variable axis stops at 700, so `font-extrabold` renders at 700.

### Hierarchy
- **Homestay `/[slug]`** (owner's comps, redesign 2026-12-20): headings are
  bold sans too, as on `/`. The name 28 → 40px (leading 1.3, 1.25 from lg);
  section and card headings 22px and 16px; the tagline 20px; the booking
  card's price 34px and a house card's 19px (20px from xl), Pine,
  `lining-nums`. The header and footer name the homestay in bold sans.
- **Booking `/[slug]/book`** (owner's comp, redesign 2026-12-22): bold sans
  throughout, no serif. The name 26 → 40px from md; card headings 18 → 20px;
  a house's name 16 → 17px and its price 18 → 20px, Pine, `lining-nums`; the
  strip's total 28px, the phone bar's 20px. In the checkout: step headings
  20px, section headings 16px, totals 24px, the amount to transfer 44px, the
  one-message pages (done, expired, paid) 23px.
- **Platform home `/`** (owner's comp, 2026-12-19): every heading is bold sans
  (Anuphan 700), not the serif. Hero 32 → 40 → 44px (leading 1.25, 1.2 at
  lg); section headings 24 → 30px; the list's label is a 32×2 Pine rule and
  14px semibold Pine text. The wordmark in the header and footer is bold sans
  too.
- **Title** (serif 400, `text-2xl`, 24px): card titles off the guest pages.
- **Price** (serif 400, `text-3xl`, 30px, `tabular-nums`): nightly prices on
  house rows; the `฿` and "/คืน" sit beside it in body-sm.
- **Body** (sans 400, 16px, `leading-relaxed` 1.625): running text and every
  input on phones (16px stops iOS zooming into a focused field).
- **Body small** (sans 400, 14px, 1.625): secondary copy, list rows,
  dashboard text. Today's most common paragraph size.
- **Label** (sans 600, 14px): button labels, form labels, tabs. Latin labels
  may be uppercase with `tracking-widest`; Thai labels never.
- **Caption** (sans 500, 12px): chips, badges, legends, helper lines. The
  floor: nothing smaller.

#### Mist Ridge steps (guest pages)
The guest pages (`/[slug]`, `/[slug]/book`) set some roles in px between the
Tailwind steps, sized for Thai at phone widths. They are part of the system,
recorded here after the 2026-12-15 critique (owner: document, don't snap):
- **22px** bold sans: section headings on `/[slug]`; the footer name is 26px.
- **19px** bold sans: dialog titles on `/book`.
- **15px** sans: the guest pages' UI text: buttons, links, "read more",
  list rows, the address line.
- **13px** sans: meta on the guest pages: impression chips, the price label,
  badges, contact pills, the phone bar's stay line, helper lines in checkout.

Use these steps for their roles on the guest pages; dashboard and admin keep
the Tailwind steps above.

### Named Rules
**The No-Track Thai Rule.** Letter-spacing and `uppercase` are Latin-only.
Tracking pulls Thai vowels and tone marks away from their consonants. Gate it
UI copy on the locale (the footer's
labels); gate host text (names, taglines) on its script with `hasThai`
(`src/lib/utils.ts`), since it stays Thai on the English page when untranslated
(`booking-footer.tsx`).

**The Upright Thai Rule.** Never italicise Thai. Noto Serif Thai ships no
italic, so the browser fakes a slant. Emphasise with Forest colour or weight.
Host text decides by its script (`hasThai`), not the page language.

**The 12px Floor.** No text under 12px, Thai or Latin. Thai running text is
14px minimum, 16px in inputs.

## Layout

Tailwind v4 defaults; nothing in `globals.css` overrides them.

- **Breakpoints:** `sm` 640px, `md` 768px, `lg` 1024px, `xl` 1280px, `2xl`
  1536px. `md` is the phone/desktop switch for booking UI (the phone bar
  gives way to the summary strip); the dates and the houses sit side by side
  from `lg`.
- **Containers:** `max-w-7xl` (1280px) for headers and wide pages;
  1080px for the checkout (the form beside a 360px summary from `lg`);
  `max-w-3xl` (768px) for closing bands and reading columns; `max-w-md` / `max-w-sm` for forms and dialogs.
- **Gutters:** 16px (`px-4`) on phones, 24px (`sm:px-6`), 32px (`lg:px-8`).
  A container is never wider than its viewport minus the gutter: at 1280px a
  `max-w-7xl` container needs its gutter or content touches the edge.
- **Rhythm:** a 4px base (`--spacing: 0.25rem`). Guest sections breathe at
  56px on phones (`py-14`), 80px on tablets (`md:py-20`) and 112px from `lg`
  (`lg:py-28`); dark bands use 96 → 128px. Dashboard pages pad 16 / 24 / 32px
  (`p-4 sm:p-6 lg:p-8`).
- **Section heading column:** the `/[slug]` heading-beside-text sections split
  5/7 on tablets and 4/8 from `lg`; at 4/12 a 36px Thai heading splits mid-word.
- **Phones:** the `/[slug]` hero fills the screen (`100svh`, settled). The
  sticky booking bar sits above the home indicator
  (`pb-[env(safe-area-inset-bottom)]`). Horizontal swipe rows keep the page
  gutter on their first item (`scroll-padding` / `scroll-pl-4`).
- **Density by surface:** guest pages are airy; the host dashboard is
  compact cards in a single column on phones; admin is denser lists:
  rows on phones, tables from `md` (2026-11-20).
- **Targets:** 44 × 44px on phones for anything tapped often; never under 24
  × 24px (WCAG 2.5.8).

## Elevation & Depth

Flat at rest (the owner's choice). Depth is tonal: Warm Ivory page, white
cards with a 1px Sand border, Linen insets inside them. Shadow appears only on
layers that float above the page, and its job is separation, not decoration.

### Shadow Vocabulary
- **Popover** (`shadow-md`, Tailwind default): dropdowns, selects, popovers
  (shadcn defaults, unchanged).
- **Modal** (`shadow-lg`): dialogs and sheets (shadcn defaults), over a
  `bg-black/50` overlay.
- **Sticky bars:** a 1px Sand border on the edge that meets content, no
  shadow and no blur.

### Named Rules
**The Flat-at-Rest Rule.** Cards, buttons and inputs carry no shadow at rest.
`shadow-lg`/`shadow-xl` on a CTA or a summary card, and hover lift on a card
that is not a link, are drift. One exception, on the platform home `/`
(owner's comp, 2026-12-19) and the homestay page `/[slug]` (owner's comps,
2026-12-20): their white cards and photo tiles sit on Mist with `shadow-soft`
(`globals.css`: a 1px and a 24px Ink-tinted shadow, both faint), and `/`'s
hero search panel with `shadow-md`. `/[slug]`'s floating bottom bar carries a
deeper shadow, since it floats over the page.

## Shapes

Radius comes from `--radius: 0.625rem` (shadcn): `sm` 6px, `md` 8px, `lg`
10px, `xl` 14px, `2xl` 18px; `full` for pills. The form language is soft but
not bubbly.

- **Pills** (`rounded-full`): every button, chip, badge, segmented control
  and step dot.
- **14px** (`rounded-xl`): inputs, inner panels, alert boxes, house photos on
  `/[slug]`; on `/book` the cards too (`rounded-[14px]`, `shadow-soft`), with
  10px notes and 8px photos inside.
- **18px** (`rounded-2xl`): content cards, `/book`'s summary strip, phone bar
  and centred dialogs; its sheets take 20px top corners.
- **10px** (`rounded-lg`): dialogs (shadcn default).
- Borders are 1px Sand; a selected option takes a 1px Forest border on Forest
  Mist.
- One radius per role: a card never mixes 14px and 22px corners with the same
  job elsewhere.

## Components

### Buttons
- **Shape:** pill (9999px), 48px tall for primary actions (`h-12`, or
  `py-3.5` for full-width), 40px in dense dashboard rows.
- **Primary:** Forest fill, white label 14px semibold. Latin labels may be
  uppercase with `tracking-widest`; Thai labels stay unspaced.
- **Hover / Focus:** hover to Forest Hover. Focus is a 2px solid Forest ring
  with a 2px offset (7.49:1). A ring at `brand/40` is too faint (1.94:1).
  shadcn's `--ring` is Forest app-wide (2026-11-14): `Button` and `Badge` draw
  that ring, inputs, selects, switches and tabs get a Forest border on focus,
  and the dialog and sheet close buttons ring on keyboard focus only.
- **Secondary:** white fill, 1px Sand border, Teak Deep label, the same
  pill. On a photo, white at 90% with no border.
- **Ghost / link:** Forest text, underline on hover. Dashboard icon buttons
  are ghost, at least 40px (44px on phones), and always carry an
  `aria-label`.
- **Disabled:** 50% opacity, `cursor-not-allowed`, no hover change. The house
  card's "Select this house" stays disabled until both dates are chosen
  (settled).
- **Never:** the shadcn default variant (near-black), gradients, shadows.

### Chips
- **Style:** Sand fill, Teak text, 12px medium, pill, `2px 10px`.
- **State:** a selected filter chip takes Forest Mist with a Forest border.

### Cards / Containers
- **Corner Style:** 18px for content cards; 14px for inner panels.
- **Background:** white on Warm Ivory; Linen for empty or inset panels.
- **Shadow Strategy:** none at rest (see Elevation).
- **Border:** 1px Sand.
- **Internal Padding:** 20px on phones (`p-5`), 32px from `lg` (`lg:p-8`).
- **Nesting:** at most one surface inside a card. An icon disc inside an
  empty panel inside a card is one layer too many.

### Inputs / Fields
- **Style:** white, 1px `earth-500` border (4.33:1), 14px radius, 14px padding,
  16px text on phones, a leading icon in `earth-500` where it helps.
- **Label:** above the field, Teak 14px semibold, unspaced, tied to the input
  with `htmlFor`/`id`. Placeholder is an example, never the label.
- **Focus:** 2px solid Forest ring. Never `ring-0` with only a border shift.
- **Error:** `destructive` border, message below in `destructive` 12px with
  `role="alert"`, linked by `aria-describedby`.
- **Disabled:** 50% opacity, not editable.

### Navigation
- **Guest header:** transparent over the hero; once scrolled, solid white with
  a 1px Sand bottom border, no glass. Brand mark and name left; language and
  menu right, each a 44px target.
- **Guest phone menu** (`FullScreenMenu`, redesign 2026-12-27): a white panel
  that drops over the header, as tall as its list, with the page dimmed behind;
  20px bottom corners, a 400px column at the right from `sm`. Top row 68px like
  the solid header: name, "TH / EN", labelled X. Then left-aligned 44px rows
  (20px Pine icon, 16px label) in groups divided by a line; host links are
  Ink 2. The landing's Pine Book pill stays at the bottom while the list
  scrolls.
- **`/book`'s one next step** (`use-next-step.ts`, redesign 2026-12-22): the
  phone bar and the summary strip always offer the same single action: pick
  dates (the check-out alone once the check-in is picked) → pick a house →
  "จองเลย" (or "เลือกวันอื่น" when no house is free).
  Phones: a floating Pine Deep bar, 18px corners, 12px from the edges, a white
  button. From `md`: a Pine Mist strip under the two cards, a Pine pill; it
  holds to the bottom of the screen once a house is chosen. With the guest AI
  assistant on, an icon-only button sits at the bar's left; from 768px the
  assistant opens from an outline corner button into a non-modal right panel
  (380px, no scrim).
- **Host dashboard:** collapsible sidebar from `lg`; below it a 56px top bar
  with a menu button (44px target) and a drawer. Active item: Forest icon and
  text.
- **Admin:** an earth-toned sidebar with an active-item indicator.

### Dialogs, Sheets, Menus
- **Dialog** (shadcn): centered, 10px radius, `shadow-lg`, `bg-black/50`
  overlay; one primary pill at the bottom; an X close with an accessible
  name.
- **`/book`'s dialogs** (`SHEET_DIALOG` in `pill-classes.ts`): a bottom sheet
  on phones, centred from `sm`; the title and the footer stay put, the body
  scrolls. Used for a house's details, changing dates in the checkout, and
  short questions.
- **Dropdowns and Select** (shadcn): 8px radius, `shadow-md`, 44px rows on
  phones.

### Calendars
- **Stay calendar on `/book`** (`stay-calendar.tsx`, react-day-picker 9,
  redesign 2026-12-22): one calendar both shows what is free and picks the
  stay. It is open in the first card, "ปฏิทินบ้านพักว่าง", at every width
  (owner, 2026-12-24; two months when the card is 540px or wider). A check-in
  tags every house ว่าง or จองแล้ว for that night. On phones a tapped day
  brings the houses into view: a check-in stops at its own week, so the
  check-out can still be tapped; a full stay goes to the houses. Days are 44px
  (42px from `lg`), narrower when the card is under 308px inside; check-in and check-out are
  Pine circles joined by a Pine Mist band; today is an outlined circle. A tap
  after a full stay starts a new one. A night is full only when every house is
  taken; an amber-100 circle under a plain Ink number means some are (owner,
  2026-12-31; it was a small dot). The month's name is a button
  (chevron, Mist when open): it opens the months in the days' own space, four
  a row under their year, the one on show filled Pine.
- **Date picker** (shadcn `Calendar`): the change-dates flow and the
  dashboard.
- **One calendar language:** every guest calendar uses the same round legend
  swatches (`calendar-legend.tsx`; `/book` draws its own to match) and the same
  booked night: red-100 fill, red-700 number (4.5:1), struck through with a
  solid 2px red-500 line (thinner vanishes on 1x screens). A booked
  night never looks like a past day. Day focus is a 2px solid Forest ring
  with a 2px offset.
- **A house's own calendar** (in its details dialog) is view only: its days
  are text, not buttons.

### Badges and Status
- **Normative:** admin's `StatusBadge` tones (`src/components/admin/status-badge.tsx`):
  confirmed Forest, completed Teak, pending amber, cancelled and rejected
  destructive, inactive muted. Caption type, pill.
- The host dashboard's per-status Tailwind colours (yellow, blue, green,
  purple) are drift.

### Feedback and States
- **Toasts:** sonner, `richColors`, top-right. Success, error and warning
  take the Status colours above (`globals.css`); sonner's own tints fail AA.
- **Loading:** shadcn `Skeleton` for content; `Loader2` spinners only inside
  the button that is working.
- **Empty states:** admin's `EmptyState` pattern: icon, title, one line, one
  action.
- **Errors:** say what happened and the next step, with a way out.

## Do's and Don'ts

### Do:
- **Do** use Forest (#2F5D50) for every primary action, selection and focus
  ring.
- **Do** set text on light surfaces in `earth-600` (#75604e) or darker, and
  in `earth-300` or lighter on Charcoal.
- **Do** give every input a visible label tied to it with `htmlFor`, a 1px
  `earth-500` border and a 2px solid Forest focus ring.
- **Do** keep tap targets at 44 × 44px on phones and never under 24 × 24px.
- **Do** keep tracking and uppercase to Latin text; reuse the locale gate in
  `booking-footer.tsx`.
- **Do** keep cards flat: white, 1px Sand border, 18px radius.
- **Do** start content visible. Motion may refine an entrance; it may not
  hide content until JavaScript runs.
- **Do** wrap every motion tree in `RespectReducedMotion`, and give every CSS
  keyframe a `prefers-reduced-motion` rule.
- **Do** keep UI transitions under 300ms and animate only `transform` and
  `opacity`.
- **Do** set serif amounts with `lining-nums tabular-nums`: Playfair's default
  old-style figures made "฿0" read "฿o" on the dashboard's money pages
  (2026-11-20).
- **Do** show prices with `tabular-nums`, and "เริ่มต้น" (from) whenever the
  figure is a minimum.

### Don't:
- **Don't** use the shadcn default `Button` variant, `bg-primary` or
  `text-primary`: they render near-black (#171717).
- **Don't** set text in `earth-400` (2.98:1) or `earth-500` (4.33:1) on light
  surfaces, or in `earth-500` on Charcoal (3.03:1).
- **Don't** letter-space or italicise Thai (`tracking-*`, `uppercase`,
  `italic` on Thai strings).
- **Don't** set text under 12px (`text-[9px]`, `text-[10px]`, `text-[11px]`,
  `text-[0.7rem]`).
- **Don't** use gradients (`bg-gradient-to-*`), glass (`.glass-nav`,
  `backdrop-blur` on bars) or `shadow-lg`/`shadow-xl` on cards and buttons.
  Black scrims under text on a photo are not decoration and may fade
  (`bg-linear-to-*` from `black/60`): the `/` hero from md, its card scores and
  its province tiles (owner's comp, 2026-12-19).
- **Don't** use `rounded-3xl` on cards, or nest more than one surface inside
  a card.
- **Don't** use raw Tailwind greys (`gray-*`, `slate-*`) or hard-coded hexes
  (`bg-[#f8f9fa]`, `bg-[#F83858]`, `text-[#111111]`); use the `earth-*` scale.
- **Don't** colour booking statuses per screen; use the `StatusBadge` tones.
- **Don't** add hover lift to cards that are not links.
- **Don't** use `transition-all`; name the properties.
- **Don't** invent testimonials, people, numbers or claims (the placeholder
  reviews section on `/` was deleted on 2026-11-13). The reviews on `/` since
  2026-12-19 (owner's comp) are real rows from `reviews`, picked by
  `pickReviewQuotes`; with none to quote the section does not render.
