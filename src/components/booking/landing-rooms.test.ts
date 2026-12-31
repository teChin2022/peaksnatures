// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BeforeStayCard, LandingRooms, type LandingRoom } from "@/components/booking/landing-rooms";

vi.mock("next-intl", () => ({
  useTranslations: () =>
    Object.assign(
      (key: string, values?: Record<string, unknown>) =>
        values && "count" in values ? `${key}(${values.count})` : values && "time" in values ? `${key} ${values.time} น.` : key,
      {
        rich: (key: string) => key,
      },
    ),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => createElement("a", { href, ...rest }, children),
}));

// Tells React this is a test renderer, so act() flushes effects without warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ROOM: LandingRoom = {
  id: "room-1",
  name: "บ้านริมธาร",
  price: 1500,
  max_guests: 2,
  quantity: 3,
  images: [],
  is_active: true,
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const render = (rooms: LandingRoom[], bookingDisabled?: boolean) =>
  act(() => root.render(createElement(LandingRooms, { rooms, bookHref: "/baan/book", bookingDisabled })));
const houseLinks = () => container.querySelectorAll('li a[href^="/baan/book#house-"]');

describe("LandingRooms", () => {
  it("shows each house with its guests and tonight's price", () => {
    render([ROOM]);
    const card = container.querySelector("li")!;
    expect(card.querySelector("h3")!.textContent).toBe("บ้านริมธาร");
    expect(card.textContent).toContain("guestsCount(2)");
    expect(card.textContent).toContain("฿1,500");
  });

  // Owner's pick, 2026-12-20: the page knows no dates, so the badge counts the houses of a kind, never "free".
  it("badges an open house with how many of it there are, and a closed one as closed", () => {
    render([ROOM, { ...ROOM, id: "room-2", is_active: false }]);
    const [open, closed] = [...container.querySelectorAll("li")];
    expect(open.textContent).toContain("unitCount(3)");
    expect(closed.textContent).toContain("roomClosed");
    expect(closed.textContent).not.toContain("unitCount");
  });

  // Re-critique 2026-12-16 (F5): nothing said several houses fit one booking. Since 2026-12-21 the houses' subtitle says
  // it, not the before-stay card, where it made the row's tallest card taller (owner: the cards' content was uneven).
  it("says several houses fit one booking in the subtitle, only when they do and bookings are on", () => {
    const subtitle = () => container.querySelector("h2 + p")!.textContent;
    render([ROOM]);
    expect(subtitle()).toBe("chooseSubtitle");
    act(() => root.render(createElement(LandingRooms, { rooms: [ROOM], bookHref: "/baan/book", severalHouses: true })));
    expect(subtitle()).toBe("severalHouses");
    act(() => root.render(createElement(LandingRooms, { rooms: [ROOM], bookHref: "/baan/book", severalHouses: true, bookingDisabled: true })));
    expect(subtitle()).toBe("chooseSubtitle");
  });

  // Owner, 2026-12-22: the first price a guest meets is the page's "from" price; the page gave them in the order added.
  it("leads with the cheapest open house, and ends with the closed ones", () => {
    render([
      { ...ROOM, id: "closed", name: "ปิด", price: 900, is_active: false },
      { ...ROOM, id: "v2", name: "V2", price: 3500 },
      { ...ROOM, id: "v3", name: "V3", price: 3900 },
      { ...ROOM, id: "v1", name: "V1", price: 2900 },
    ]);
    expect([...container.querySelectorAll("li h3")].map((h) => h.textContent)).toEqual(["V1", "V2", "V3", "ปิด"]);
  });

  // Owner, 2026-12-22: /book tagged its popular house and led with it; this page showed nothing of it.
  it("tags the popular house and leads with it, then the cheapest", () => {
    const rooms = [
      { ...ROOM, id: "v1", name: "V1", price: 2900 },
      { ...ROOM, id: "closed", name: "ปิด", price: 900, is_active: false },
      { ...ROOM, id: "v3", name: "V3", price: 3900 },
      { ...ROOM, id: "v2", name: "V2", price: 3500 },
    ];
    act(() => root.render(createElement(LandingRooms, { rooms, bookHref: "/baan/book", popularRoomId: "v3" })));
    const cards = [...container.querySelectorAll("li")];
    expect(cards.map((c) => c.querySelector("h3")!.textContent)).toEqual(["V3", "V1", "V2", "ปิด"]);
    expect(cards.map((c) => c.textContent!.includes("popular"))).toEqual([true, false, false, false]);
  });

  it("renders nothing without houses", () => {
    render([]);
    expect(container.innerHTML).toBe("");
  });

  // Critique 2026-12-13: every card went to plain /book, where the guest had to find the house again.
  it("takes each open house's button to that house on /book", () => {
    render([ROOM, { ...ROOM, id: "room-2", name: "บ้านบนดอย" }]);
    expect([...houseLinks()].map((a) => a.getAttribute("href"))).toEqual(["/baan/book#house-room-1", "/baan/book#house-room-2"]);
    expect(houseLinks()[0].textContent).toBe("chooseHouse");
  });

  it("leaves the button off a closed house, and off every house while bookings are off", () => {
    render([ROOM, { ...ROOM, id: "room-2", is_active: false }]);
    expect(houseLinks()).toHaveLength(1);
    render([ROOM], true);
    expect(houseLinks()).toHaveLength(0);
  });

  it("links the heading to /book's dates and prices, but not while bookings are off", () => {
    render([ROOM]);
    const all = container.querySelector('a[href="/baan/book"]')!;
    expect(all.textContent).toBe("viewAllDates");
    render([ROOM], true);
    expect(container.querySelector('a[href="/baan/book"]')).toBeNull();
  });

  // Critique 2026-12-15 (F27): a house without photos left an empty pale frame. Owner: a quiet house icon instead.
  it("marks a house without photos with a quiet icon, and none once it has a photo", () => {
    render([ROOM]);
    const icon = container.querySelector("li svg.text-fog")!;
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    render([{ ...ROOM, images: ["https://x.example/a.webp"] }]);
    expect(container.querySelector("li svg.text-fog")).toBeNull();
    expect(container.querySelector("li img")!.getAttribute("alt")).toBe("บ้านริมธาร");
  });

  // Critique 2026-12-13: a house showed one photo and tapping it did nothing; its others hid, unlabelled, in the gallery.
  it("opens a house's own photos from its card, in the gallery's viewer", () => {
    render([
      { ...ROOM, images: ["/h1.jpg", "/h2.jpg", "/h3.jpg"] },
      { ...ROOM, id: "room-2", name: "บ้านบนดอย", images: ["/d1.jpg"] },
    ]);
    const openers = [...container.querySelectorAll("li button")];
    expect(openers).toHaveLength(1);
    expect(openers[0].querySelector(".sr-only")!.textContent).toBe("บ้านริมธาร: showAllCount(3)");
    // /book's count chip, on the photo: screen readers already hear the count in the label.
    expect(openers[0].querySelector('span[aria-hidden="true"]')?.textContent).toBe("3");

    act(() => (openers[0] as HTMLButtonElement).click());

    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("บ้านริมธาร");
    expect(dialog.textContent).toContain("1 / 3");
    expect(dialog.querySelectorAll('button[aria-label="photoAlt"]')).toHaveLength(3);
  });

  // A long name was cut to "ห้องครอบ…" on phones and tablets: it wraps instead.
  it("wraps a long house name rather than cutting it", () => {
    render([ROOM]);
    expect(container.querySelector("li h3")!.className).not.toContain("truncate");
  });

  it("dims a closed house's photo only, so its text stays readable", () => {
    render([{ ...ROOM, is_active: false, images: ["/h1.jpg"] }]);
    expect(container.querySelector("li img")!.getAttribute("class")).toContain("grayscale");
    expect(container.querySelector("li h3")!.className).not.toContain("opacity");
  });
});

type Props = Parameters<typeof BeforeStayCard>[0];
const renderCard = (props: Props = {}) => act(() => root.render(createElement(BeforeStayCard, props)));

describe("BeforeStayCard", () => {
  // Critique 2026-12-13: the times sat only in the host's prose. Same wording as /book's "before you stay".
  it("lists the stay times, each only when the host set it", () => {
    renderCard({ checkInTime: "14:00", checkOutTime: "11:00" });
    expect(container.textContent).toContain("checkInTime");
    expect(container.textContent).toContain("checkOutTime");
    renderCard({ checkInTime: "14:00" });
    expect(container.textContent).not.toContain("checkOutTime");
  });

  // Critique 2026-12-15: always said, since at 0 days the cancel API refuses guests.
  it("says the free-cancellation window, or that there is none", () => {
    renderCard({ cancellationDays: 7 });
    expect(container.textContent).toContain("cancellationPolicyNote");
    renderCard({ cancellationDays: 0 });
    expect(container.textContent).toContain("cancellationNone");
    expect(container.textContent).not.toContain("cancellationPolicyNote");
  });

  // A quick-only host confirms by hand, so "confirmed automatically" would be false there (critique 2026-12-13).
  // Layout A (owner, 2026-12-21): the one long sentence became three numbered steps.
  it("promises automatic confirmation only when the host takes slip bookings", () => {
    renderCard();
    const steps = () => [...container.querySelectorAll("ol > li")].map((li) => li.textContent);
    expect(steps()).toEqual(["1paymentStepTransfer", "2paymentStepUploadSlip", "3paymentStepAutoConfirm"]);
    renderCard({ quickOnly: true });
    expect(steps()).toEqual(["1paymentStepTransfer", "2paymentStepSendSlip", "3paymentStepHostConfirms"]);
  });

  it("sets each time in bold, as the comp does", () => {
    renderCard({ checkInTime: "14:00" });
    expect(container.querySelector("li")!.textContent).toBe("checkInTime 14:00 น.");
    expect(container.querySelector("li b")!.textContent).toBe("14:00 น.");
  });

  it("drops paying and cancelling while bookings are off, but keeps the times", () => {
    renderCard({ bookingDisabled: true, checkInTime: "14:00", cancellationDays: 7 });
    expect(container.textContent).toContain("checkInTime");
    for (const key of ["paymentHow", "paymentStepTransfer", "cancellationPolicyNote"]) expect(container.textContent).not.toContain(key);
  });

  it("links to the policies only when the host wrote them", () => {
    renderCard();
    expect(container.querySelector('a[href="#policies"]')).toBeNull();
    renderCard({ hasPolicies: true });
    expect(container.querySelector('a[href="#policies"]')!.textContent).toBe("readPolicies");
  });

  it("renders nothing with nothing to say", () => {
    renderCard({ bookingDisabled: true });
    expect(container.innerHTML).toBe("");
  });
});
