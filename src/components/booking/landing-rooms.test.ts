// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LandingRooms, type LandingRoom } from "@/components/booking/landing-rooms";

vi.mock("next-intl", () => ({ useTranslations: () => Object.assign((key: string) => key, { rich: (key: string) => key }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom does no layout; the description's cut is covered in expandable-text.test.ts.
class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

const ROOM: LandingRoom = {
  id: "room-1",
  name: "บ้านริมธาร",
  description: "<p>ตื่นมากับทะเลหมอก</p>",
  price: 1500,
  max_guests: 2,
  images: [],
  is_active: true,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

type Terms = { checkInTime?: string | null; checkOutTime?: string | null; cancellationDays?: number };
const render = (rooms: LandingRoom[], bookingDisabled?: boolean, quickOnly?: boolean, terms: Terms = {}) =>
  act(() => root.render(createElement(LandingRooms, { rooms, bookHref: "/baan/book", bookingDisabled, quickOnly, ...terms })));
const bookLinks = () => container.querySelectorAll('a[href^="/baan/book"]');

// Re-critique 2026-12-16 (F5): nothing said several houses fit one booking (/book's group booking, both modes).
describe("LandingRooms several-houses line", () => {
  it("says several houses fit one booking when two or more are open", () => {
    render([ROOM, { ...ROOM, id: "room-2", name: "บ้านริมดอย" }]);
    expect(container.querySelector("ul")!.textContent).toContain("severalHouses");
  });

  it("says nothing of it with one house, or when the host can't take bookings", () => {
    render([ROOM]);
    expect(container.textContent).not.toContain("severalHouses");
    render([ROOM, { ...ROOM, id: "room-2" }], true);
    expect(container.textContent).not.toContain("severalHouses");
  });
});

describe("LandingRooms", () => {
  it("shows each house with its description and standard rate", () => {
    render([ROOM]);
    expect(container.textContent).toContain("บ้านริมธาร");
    expect(container.textContent).toContain("ตื่นมากับทะเลหมอก");
    expect(container.textContent).toContain("฿1,500");
  });

  it("labels the house's one price 'price', as the /book card does, never 'from'", () => {
    render([ROOM]);
    expect(container.textContent).toContain("priceTonight");
    expect(container.textContent).not.toContain("from");
  });

  // Critique 2026-12-15 (F27): from md a house without photos left an empty pale half-card. Owner: a quiet house
  // icon in the frame; phones still hide the frame, so the details take the whole card there.
  it("marks a house without photos with a quiet icon in the frame, and no icon once it has a photo", () => {
    render([ROOM]);
    const frame = container.querySelector('article [data-reveal-kind="unveil"]')!;
    expect(frame.className).toContain("hidden md:block");
    const icon = frame.querySelector("svg")!;
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.getAttribute("class")).toContain("text-fog");
    render([{ ...ROOM, images: ["https://x.example/a.webp"] }]);
    expect(container.querySelector('article [data-reveal-kind="unveil"] svg')).toBeNull();
  });

  it("renders nothing without houses", () => {
    render([]);
    expect(container.innerHTML).toBe("");
  });

  it("gives each open house a link on to the booking page", () => {
    render([ROOM, { ...ROOM, id: "room-2", name: "บ้านบนดอย" }]);
    expect(bookLinks()).toHaveLength(2);
    expect(bookLinks()[0].textContent).toContain("checkAvailability");
  });

  // Critique 2026-12-13: every card went to plain /book, where the guest had to find the house again.
  // Critique 2026-12-13: a house showed one photo and tapping it did nothing; its others hid, unlabelled, in the gallery.
  it("opens a house's own photos from its card, in the gallery's viewer", () => {
    render([
      { ...ROOM, images: ["/h1.jpg", "/h2.jpg", "/h3.jpg"] },
      { ...ROOM, id: "room-2", name: "บ้านบนดอย", images: ["/d1.jpg"] },
    ]);
    const openers = [...container.querySelectorAll("article button")];
    expect(openers).toHaveLength(1);
    expect(openers[0].textContent).toBe("บ้านริมธารshowAll (3)");

    act(() => (openers[0] as HTMLButtonElement).click());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("บ้านริมธาร");
    expect(dialog.textContent).toContain("1 / 3");
    expect(dialog.querySelectorAll('button[aria-label="photoAlt"]')).toHaveLength(3);
  });

  it("takes each house's link to that house on /book", () => {
    render([ROOM, { ...ROOM, id: "room-2", name: "บ้านบนดอย" }]);
    expect([...bookLinks()].map((a) => a.getAttribute("href"))).toEqual([`/baan/book#house-${ROOM.id}`, "/baan/book#house-room-2"]);
  });

  it("leaves the link off a closed house, and off every house while bookings are off", () => {
    render([ROOM, { ...ROOM, id: "room-2", is_active: false }]);
    expect(bookLinks()).toHaveLength(1);
    render([ROOM], true);
    expect(bookLinks()).toHaveLength(0);
  });

  it("says how paying works under the heading, but not while bookings are off", () => {
    render([ROOM]);
    expect(container.textContent).toContain("paymentNote");
    render([ROOM], true);
    expect(container.textContent).not.toContain("paymentNote");
  });

  // A quick-only host confirms by hand (guest_booking_mode "quick"), so "confirmed automatically" would be
  // false there; /book's tutorial already switches on the same rule (critique 2026-12-13, owner-approved copy).
  it("promises automatic confirmation only when the host takes slip bookings", () => {
    render([ROOM]);
    expect(container.textContent).not.toContain("paymentNoteQuick");
    render([ROOM], false, true);
    expect(container.textContent).toContain("paymentNoteQuick");
  });

  // Critique 2026-12-13: the times sat only in the host's prose and the cancellation rule was cut off on phones.
  // Same facts and wording as /book's "before you stay", each only when the host set it (no promise they didn't make).
  it("lists the stay times and the free-cancellation window under the heading, when the host set them", () => {
    render([ROOM], false, false, { checkInTime: "14:00", checkOutTime: "11:00", cancellationDays: 7 });
    const facts = container.querySelector("#rooms ul")!.textContent;
    for (const key of ["paymentNote", "checkInTime", "checkOutTime", "cancellationPolicyNote"]) expect(facts).toContain(key);

    render([ROOM], false, false, { checkInTime: null, checkOutTime: null, cancellationDays: 0 });
    const bare = container.querySelector("#rooms ul")!.textContent;
    expect(bare).toContain("paymentNote");
    for (const key of ["checkInTime", "checkOutTime", "cancellationPolicyNote"]) expect(bare).not.toContain(key);
  });

  it("shows none of the booking facts while bookings are off", () => {
    render([ROOM], true, false, { checkInTime: "14:00", checkOutTime: "11:00", cancellationDays: 7 });
    for (const key of ["paymentNote", "checkInTime", "cancellationPolicyNote"]) expect(container.textContent).not.toContain(key);
  });

  // The cards printed "01", "02" in the section mark's numeral style, right under the mark's "03" (critique 2026-12-13).
  it("numbers no house: the section mark is the section's only number", () => {
    render([ROOM, { ...ROOM, id: "room-2", name: "Baan Mok" }]);
    expect(container.querySelector('#rooms [lang="en"]')).toBeNull();
  });

  it("keeps the price and the link to /book in one row, with lining figures", () => {
    render([ROOM]);
    const link = bookLinks()[0];
    const row = link.parentElement!;
    expect(row.textContent).toContain("฿1,500");
    const price = [...row.querySelectorAll("span")].find((el) => el.textContent === "฿1,500")!;
    expect(price.getAttribute("style")).toContain("lnum");
  });
});
