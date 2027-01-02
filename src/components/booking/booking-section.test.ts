// @vitest-environment happy-dom
import { Fragment, act, createElement, forwardRef, useEffect, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BookingSection } from "@/components/booking/booking-section";
import { BookingCartProvider, useBookingCart, type CartLine } from "@/components/booking/booking-cart-context";
import { savedStayKey } from "@/lib/booking-session-store";
import { toBookingHost } from "@/lib/public-host";
import { GUEST_TYPES, makeHomestay, makeHost, makeRoom } from "../../../test/fixtures/db";
import type { GuestBookingMode } from "@/types/database";

// ── What this covers ────────────────────────────────────────────────────────
// The real BookingSection, driven from the cart to the payment step in a DOM, to
// pin which payment controls each host mode shows and what the form sends. The
// network is a fake and everything else (calendar, tutorial, animation, the
// province picker) is a stand-in, so it checks behaviour, not layout: a real
// browser run of the same flow is e2e/booking-flow.spec.ts.

const h = vi.hoisted(() => ({
  mobile: true,
  toastError: vi.fn(),
  toastWarning: vi.fn(),
  trackDemand: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));

// Keys stand in for the copy; values are appended so they can be asserted.
vi.mock("next-intl", () => {
  const t = Object.assign(
    (key: string, values?: Record<string, unknown>) => (values ? `${key}:${Object.values(values).join(",")}` : key),
    { rich: (key: string) => key, has: () => false },
  );
  return { useTranslations: () => t, useLocale: () => "th" };
});
vi.mock("sonner", () => ({ toast: { error: h.toastError, success: vi.fn(), warning: h.toastWarning, info: vi.fn() } }));
vi.mock("@/lib/demand-track", () => ({ trackDemand: h.trackDemand }));
vi.mock("@/lib/use-is-mobile", () => ({ useIsMobile: () => h.mobile }));
// The code a phone would read, as text.
vi.mock("qrcode.react", () => ({
  QRCodeSVG: ({ value }: { value: string }) => createElement("svg", { "data-qr": value }),
  QRCodeCanvas: ({ value }: { value: string }) => createElement("canvas", { "data-qr": value }),
}));
vi.mock("@/lib/prepare-slip", () => ({ prepareSlip: async (f: File) => f }));

// Animation is not under test, and AnimatePresence's exit wait would hold steps open.
vi.mock("motion/react", () => {
  const strip = ({ initial, animate, exit, transition, whileInView, whileHover, whileTap, viewport, variants, layout, layoutId, ...rest }: Record<string, unknown>) => {
    void [initial, animate, exit, transition, whileInView, whileHover, whileTap, viewport, variants, layout, layoutId];
    return rest;
  };
  const cache = new Map<string, unknown>();
  const motion = new Proxy({} as Record<string, unknown>, {
    get: (_t, tag: string) => {
      if (!cache.has(tag)) {
        cache.set(tag, forwardRef(function MotionStub(props: Record<string, unknown>, ref) { return createElement(tag, { ...strip(props), ref }); }));
      }
      return cache.get(tag);
    },
  });
  return { motion, AnimatePresence: ({ children }: { children: ReactNode }) => children, useInView: () => true, useReducedMotion: () => true };
});

// The province picker is a Radix Select; a native one is enough to choose a value.
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: ReactNode }) =>
    createElement("select", { "data-testid": "province", value, onChange: (e: { target: { value: string } }) => onValueChange(e.target.value) }, createElement("option", { value: "" }), children),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => createElement("option", { value }, children),
}));

// Stand-ins for children that are not under test.
vi.mock("@/components/booking/booking-calendar-dialog", () => ({ BookingCalendarDialog: () => null }));
// Stands in for the dialog, but shows which version of the steps it was asked for.
vi.mock("@/components/booking/booking-tutorial-dialog", () => ({
  BookingTutorialDialog: ({ quickOnly }: { quickOnly?: boolean }) =>
    createElement("i", { "data-testid": "tutorial", "data-quick-only": String(!!quickOnly) }),
}));
// Stands in for the leave warning: shows the stay it was handed, whether its
// step back would release the hold, and buttons for its actions.
vi.mock("@/components/booking/leave-booking-dialog", () => ({
  LeaveBookingDialog: ({ open, dateLabel, onLeave, stepBackReleasesHold }: { open: boolean; dateLabel: string | null; onLeave: () => void; stepBackReleasesHold?: boolean }) =>
    open
      ? createElement(
          "div",
          { "data-testid": "leave-dialog", "data-releases-hold": String(!!stepBackReleasesHold) },
          createElement("p", { "data-testid": "leave" }, dateLabel),
          createElement("button", { type: "button", onClick: onLeave }, "leave-and-clear"),
        )
      : null,
}));
vi.mock("@/components/booking/cart-line-list", () => ({ CartLineList: () => null }));

// The Turnstile widget, loaded with next/dynamic: a button that passes the challenge.
vi.mock("next/dynamic", () => ({
  default: () =>
    function FakeTurnstile({ onSuccess }: { onSuccess: (token: string) => void }) {
      return createElement("button", { "data-testid": "turnstile", onClick: () => onSuccess("tok-1") }, "challenge");
    },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// ── Fixtures ────────────────────────────────────────────────────────────────
const HOMESTAY = makeHomestay({ id: "homestay-1", facebook_url: "https://www.facebook.com/ingkhoacamp" });
const ROOM_A = makeRoom({ id: "room-a", name: "Pine House", price_per_night: 1000 });
const ROOM_B = makeRoom({ id: "room-b", name: "Oak House", price_per_night: 1500 });
const CREATED_ID = "3f2a9c1e-0000-4000-8000-123456789abc";

const day = (offset: number) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d;
};
/** The seeded stay (40 days ahead) is then 2 – 4 Feb: one month, so the month is written once (stay-text.ts). */
const pinToday = () => vi.useFakeTimers({ now: new Date(2026, 11, 24, 9), toFake: ["Date"] });

const line = (roomId: string): CartLine => ({ lineId: `line-${roomId}`, roomId, numGuests: 2, tierIds: [], optionIds: [] });

interface Calls {
  url: string;
  method: string;
  body: Record<string, unknown> | null;
}

let calls: Calls[];
let holdMs: number;
let responses: Record<string, () => Response | Promise<Response>>;
let container: HTMLDivElement;
let root: Root;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  calls = [];
  holdMs = 10 * 60_000;
  responses = {};
  h.toastError.mockClear();
  h.toastWarning.mockClear();
  h.refresh.mockClear();

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : init?.body instanceof FormData ? Object.fromEntries(init.body) : null;
    calls.push({ url, method, body });
    const key = `${method} ${url.split("?")[0]}`;
    if (responses[key]) return responses[key]();
    if (key === "POST /api/bookings/hold") return json({ hold_id: "hold-1", expires_at: new Date(Date.now() + holdMs).toISOString() });
    if (key === "POST /api/verify-slip")
      return json({ verified: true, slip_hash: "hash-1", slip_trans_ref: "TR1", payment_slip_url: "pending/x.jpg", easyslip_response: { ok: true } });
    if (key === "POST /api/bookings") return json({ booking: { id: CREATED_ID } }, 201);
    if (key === "POST /api/bookings/group") return json({ group: { id: CREATED_ID }, bookings: [{ id: "m1" }] }, 201);
    if (key === "GET /api/bookings/availability") return json({ bookedRanges: [] });
    if (url.startsWith("/api/slip-upload")) return json({}, 404);
    return json({});
  });

  // Browser APIs the form touches that happy-dom leaves out.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  URL.createObjectURL = vi.fn(() => "blob:slip");
  URL.revokeObjectURL = vi.fn();

  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  h.mobile = true;
  act(() => root.unmount());
  vi.useRealTimers();
  container.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// ── Driving the form ────────────────────────────────────────────────────────
function Seed({ rooms }: { rooms: string[] }) {
  const cart = useBookingCart();
  useEffect(() => {
    cart.setDates({ from: day(40), to: day(42) });
    for (const id of rooms) cart.addLine(line(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

async function renderForm(mode: GuestBookingMode, rooms: string[] = [ROOM_A.id], over: { facebook_url?: string | null; phone?: string | null; noHouses?: boolean; bookingDisabled?: boolean; host?: Parameters<typeof makeHost>[0]; house?: Parameters<typeof makeRoom>[0]; initialPromo?: ComponentProps<typeof BookingSection>["initialPromo"] } = {}) {
  const homestay = { ...HOMESTAY, facebook_url: over.facebook_url === undefined ? HOMESTAY.facebook_url : over.facebook_url };
  const host = toBookingHost(
    makeHost({ guest_booking_mode: mode, promptpay_id: "0812345678", phone: over.phone === undefined ? "0812345678" : over.phone, ...over.host }),
  );
  const houses = over.noHouses ? [] : [{ ...ROOM_A, ...over.house }, ROOM_B];
  const catalog = { rooms: houses, seasonalPrices: [], specialPrices: [], roomOptions: [], guestPricing: [], blockedDates: [], bookedRanges: [] };
  const { homestay: _h, ...forClient } = { ...homestay, host: null } as never as { homestay: never } & Record<string, unknown>;
  void _h;
  await act(async () => {
    root.render(
      createElement(
        BookingCartProvider as ComponentType<Omit<ComponentProps<typeof BookingCartProvider>, "children">>,
        { catalog, homestayId: HOMESTAY.id },
        createElement(
          Fragment,
          null,
          createElement(Seed, { rooms }),
          createElement(BookingSection, {
            homestay: forClient as never,
            rooms: houses,
            blockedDates: [],
            host,
            bookingDisabled: over.bookingDisabled ?? false,
            initialPromo: over.initialPromo,
          }),
        ),
      ),
    );
  });
}

const text = () => document.body.textContent ?? "";
const buttons = () => [...document.body.querySelectorAll("button")];
const buttonByText = (needle: string) => buttons().find((b) => b.textContent?.includes(needle));
const waitForText = (needle: string, timeout = 3000) => vi.waitFor(() => expect(text()).toContain(needle), { timeout });

async function click(el: Element | undefined | null) {
  expect(el, "element to click").toBeTruthy();
  await act(async () => (el as HTMLElement).click());
}

async function type(selector: string, value: string) {
  const el = document.body.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!;
  expect(el, selector).toBeTruthy();
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

/** "Proceed" in the cart dialog (HeaderCart) or the desktop dock: they send this event. */
const proceed = () => act(async () => void document.dispatchEvent(new Event("proceed-booking")));
const checkoutState = () => document.body.querySelector("[data-checkout]")?.getAttribute("data-checkout");

/** The cart's proceed button on to the guest details, then the consent that sits there (as in the prototype). */
async function openDetails() {
  await proceed();
  await vi.waitFor(() => expect(checkoutState()).toBe("open"));
}
async function toDetails() {
  await openDetails();
  await click(document.body.querySelector('[data-checkout] input[type="checkbox"]'));
}

interface Details {
  name: string;
  email: string;
  phone: string;
  province: boolean;
}

/** Fills step 2. An empty string, or `province: false`, leaves that field untouched. */
async function fillDetails(over: Partial<Details> = {}) {
  const d: Details = { name: "Nok Suwan", email: "guest@example.com", phone: "0898765432", province: true, ...over };
  if (d.name) await type("#bk-name", d.name);
  if (d.email) await type("#bk-email", d.email);
  if (d.phone) await type("#bk-phone", d.phone);
  if (d.province) {
    const option = document.body.querySelector<HTMLOptionElement>('[data-testid="province"] option[value]:not([value=""])')!;
    await type('[data-testid="province"]', option.value);
  }
}

/** Step 1 → 2 → 3: consent, guest details, the review, then the room holds. */
async function reachPayment(details: Partial<Details> = {}) {
  await toDetails();
  await fillDetails(details);
  await click(buttonByText("continuePayment"));
  await click(buttonByText("confirmProceed"));
  // The payment page leads with the amount to transfer.
  await waitForText("amountToTransfer");
}

const bookingPosts = () => calls.filter((c) => c.method === "POST" && /^\/api\/bookings(\/group)?$/.test(c.url));

// The Bangkok Bank warning dialog that covers step 3 for a slip (EasySlip) host until acknowledged.
const bblDialog = () => document.body.querySelector('[role="dialog"][data-testid="bbl-ack-dialog"]');

describe("the Bangkok Bank warning on the payment step", () => {
  it("covers step 3 for a host on the normal flow until the guest taps รับทราบ", async () => {
    await renderForm("normal");
    await reachPayment();

    await vi.waitFor(() => expect(bblDialog()).toBeTruthy());
    expect(bblDialog()!.textContent).toContain("bblSlipNote");
    await click(buttonByText("bblAckButton"));
    await vi.waitFor(() => expect(bblDialog()).toBeNull());
    // Step 3 goes on as before, with the note kept under the QR code as a reminder.
    expect(buttonByText("submitBooking")).toBeTruthy();
    expect(document.body.querySelector('[data-testid="bbl-slip-notice"]')).toBeTruthy();
  });

  it("shows once per checkout: not again after going back to the review and on to payment", async () => {
    await renderForm("normal");
    await reachPayment();
    await vi.waitFor(() => expect(bblDialog()).toBeTruthy());
    await click(buttonByText("bblAckButton"));
    await vi.waitFor(() => expect(bblDialog()).toBeNull());

    await click(document.body.querySelector('[data-checkout] button[aria-label="back"]'));
    await click(buttonByText("confirmProceed"));
    await waitForText("amountToTransfer");
    expect(bblDialog()).toBeNull();
  });

  it("covers step 3 for a host on both too, whose guests can still upload a slip", async () => {
    await renderForm("both");
    await reachPayment();
    await vi.waitFor(() => expect(bblDialog()).toBeTruthy());
  });

  it("never shows for a host on quick only, where no slip goes through EasySlip", async () => {
    await renderForm("quick");
    await reachPayment();
    expect(bblDialog()).toBeNull();
    expect(text()).not.toContain("bblAckButton");
  });
});

// ── The guest details form ──────────────────────────────────────────────────
describe("the guest details step", () => {
  const holdsRequested = () => calls.filter((c) => c.method === "POST" && c.url === "/api/bookings/hold");

  it("does not mark the province as required", async () => {
    await renderForm("normal");
    await toDetails();

    const label = document.body.querySelector('label[for="bk-province"]')!;
    expect(label.textContent).toContain("province");
    expect(label.textContent).not.toContain("*");
    // The other three still are.
    for (const id of ["bk-name", "bk-email", "bk-phone"]) {
      expect(document.body.querySelector(`label[for="${id}"]`)?.textContent).toContain("*");
    }
  });

  it("lets a guest go on to payment without choosing a province, and sends none", async () => {
    await renderForm("quick");
    await reachPayment({ province: false });

    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    expect(bookingPosts()[0].body).not.toHaveProperty("guest_province");
    expect(text()).not.toContain("fieldRequired");
  });

  it("still sends the province when the guest chooses one", async () => {
    await renderForm("quick");
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    expect(bookingPosts()[0].body).toHaveProperty("guest_province", expect.any(String));
  });

  it.each([
    ["name", { name: "" }],
    ["email", { email: "" }],
    ["phone", { phone: "" }],
  ] as const)("still stops a guest who leaves out the %s, before any room is held", async (_field, over) => {
    await renderForm("normal");
    await toDetails();
    await fillDetails(over);
    await click(buttonByText("continuePayment"));

    expect(text()).toContain("fieldRequired");
    expect(buttonByText("confirmProceed")).toBeUndefined();
    expect(holdsRequested()).toHaveLength(0);
  });

  // The form shows phone before email, so the first error the guest is taken to is the phone's.
  it("takes the guest to the phone when both the phone and the email are wrong", async () => {
    await renderForm("normal");
    await toDetails();
    await fillDetails({ phone: "081", email: "not-an-email" });
    await click(buttonByText("continuePayment"));

    expect(text()).toContain("errorInvalidPhone");
    expect(document.activeElement?.id).toBe("bk-phone");
  });

  // A +66 number arrives here as 66 + the first eight digits: refuse it with the 0 format, don't save it.
  it("asks for the 0 format when the number does not start with 0", async () => {
    await renderForm("normal");
    await toDetails();
    await fillDetails({ phone: "6681234567" });
    await click(buttonByText("continuePayment"));

    expect(text()).toContain("errorPhoneStartZero");
    expect(document.activeElement?.id).toBe("bk-phone");
    expect(buttonByText("confirmProceed")).toBeUndefined();
    expect(holdsRequested()).toHaveLength(0);
  });

  it("caps the name and the note at the lengths the booking routes accept", async () => {
    await renderForm("normal");
    await toDetails();

    expect(document.body.querySelector<HTMLInputElement>("#bk-name")!.maxLength).toBe(200);
    expect(document.body.querySelector<HTMLTextAreaElement>("#bk-note")!.maxLength).toBe(2000);
  });
});

// ── The payment step, per host mode ─────────────────────────────────────────
describe("a homestay with no house open", () => {
  it("says nothing can be booked yet and offers the host, instead of asking for dates", async () => {
    await renderForm("normal", [], { noHouses: true });
    expect(text()).toContain("noHousesTitle");
    expect(text()).not.toContain("noRoomSelected");
    expect(document.body.querySelector('a[href^="tel:"]')).toBeTruthy();
  });
});

describe("the how-to-book guide follows the host's mode", () => {
  const tutorialQuickOnly = () => document.body.querySelector('[data-testid="tutorial"]')?.getAttribute("data-quick-only");

  it("words the guide for the automatic slip check on the normal flow, with no description above the cart", async () => {
    await renderForm("normal");
    expect(text()).not.toContain("howItWorks");
    expect(tutorialQuickOnly()).toBe("false");
  });

  it("words the guide for sending the slip in chat to a quick-only host", async () => {
    await renderForm("quick");
    expect(text()).not.toContain("howItWorks");
    expect(tutorialQuickOnly()).toBe("true");
  });

  it("keeps the normal wording for a host still saved on both, whose slip upload still works", async () => {
    await renderForm("both");
    expect(text()).not.toContain("howItWorksQuick");
    expect(tutorialQuickOnly()).toBe("false");
  });
});

describe("BookingSection payment step", () => {
  it("offers only the slip upload to a host on the normal flow", async () => {
    await renderForm("normal");
    await reachPayment();

    // The slip upload sits on the payment page itself: no "I have transferred" screen in between.
    expect(buttonByText("submitBooking")).toBeTruthy();
    expect(document.body.querySelector('input[type="file"]')).toBeTruthy();
    expect(buttonByText("quickSubmit")).toBeUndefined();
    expect(text()).toContain("phoneStepTransfer");
    expect(text()).not.toContain("quickPayStep4");
    expect(text()).not.toContain("quickNoSlipTitle");
    // Before the transfer: Bangkok Bank slips take minutes to check, so steer guests to another bank.
    expect(document.body.querySelector('[data-testid="bbl-slip-notice"]')?.textContent).toBe("bblSlipNote");
  });

  it("walks a phone through its banking app, and only a phone", async () => {
    await renderForm("normal");
    await reachPayment();
    expect(text()).toContain("phoneStepOpen");
    expect(text()).not.toContain("payStep4");
    expect(text()).toContain(`promptpayHost:${makeHost().name}`);

    // The same page on a computer or tablet: the list it always had.
    act(() => root.unmount());
    root = createRoot(container);
    h.mobile = false;
    await renderForm("normal");
    await reachPayment();
    expect(text()).toContain("payStep4");
    expect(text()).not.toContain("phoneStep");
  });

  it("gives a phone the account number to copy when the host shows a bank account", async () => {
    await renderForm("normal", undefined, { host: { payment_display: "bank", bank_name: "KBank", bank_account_number: "123-4-56789-0", bank_account_name: "Napa" } });
    await reachPayment();
    expect(text()).toContain("123-4-56789-0");
    expect(buttonByText("phoneCopy")).toBeTruthy();
    expect(document.body.querySelector("canvas")).toBeNull();
  });

  it("offers only 'I have transferred — place booking' to a host on quick, with no upload step", async () => {
    await renderForm("quick");
    await reachPayment();

    expect(buttonByText("quickSubmit")).toBeTruthy();
    expect(buttonByText("submitBooking")).toBeUndefined();
    expect(text()).not.toContain("waitingForSlip");
    expect(text()).toContain("quickPayStep4");
    // Says up front that no slip is uploaded here and that it goes to the host in chat.
    expect(text()).toContain("quickNoSlipTitle");
    expect(text()).toContain("quickNoSlipDesc");
    // No slip goes through EasySlip here, so the Bangkok Bank note does not apply.
    expect(text()).not.toContain("bblSlipNote");
  });

  it("keeps the slip upload first and adds the quick way as a second choice, for a host on both", async () => {
    await renderForm("both");
    await reachPayment();

    expect(buttonByText("submitBooking")).toBeTruthy();
    expect(buttonByText("quickSubmitAlt")).toBeTruthy();
    expect(buttonByText("quickSubmit")?.textContent).toBe("quickSubmitAlt");
    expect(text()).not.toContain("quickNoSlipTitle");
    expect(text()).toContain("bblSlipNote");
  });

  // The slip page shows the homestay's name and photo, so the code beside the upload carries its address.
  it("lets a phone upload the slip on a page that knows the homestay", async () => {
    h.mobile = false;
    await renderForm("normal");
    await reachPayment();
    const codes = [...document.body.querySelectorAll("[data-qr]")].map((el) => el.getAttribute("data-qr")!);
    const link = new URL(codes.find((c) => c.includes("/upload-slip/"))!);
    expect(link.pathname).toMatch(/^\/upload-slip\/[0-9a-f-]{36}$/);
    expect(link.searchParams.get("h")).toBe(HOMESTAY.slug);
  });
});

describe("placing a quick booking", () => {
  it("sends no slip, only the quick flag, and shows the code, the amount and the way to reach the host", async () => {
    await renderForm("quick");
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    const posts = bookingPosts();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("/api/bookings");
    expect(posts[0].body).toMatchObject({
      homestay_id: "homestay-1",
      room_id: "room-a",
      guest_email: "guest@example.com",
      quick: true,
      easyslip_verified: false,
      total_price: 2000,
    });
    for (const key of ["slip_hash", "slip_trans_ref", "payment_slip_url", "easyslip_response"]) {
      expect(posts[0].body).not.toHaveProperty(key);
    }
    expect(calls.some((c) => c.url === "/api/verify-slip")).toBe(false);

    expect(text()).toContain("3f2a9c1e");
    expect(text()).toContain("amountToTransfer");
    expect(document.body.querySelector('a[href="https://m.me/ingkhoacamp"]')).toBeTruthy();
    expect(document.body.querySelector('a[href="tel:0812345678"]')).toBeTruthy();
  });

  it("books several houses through the cart route, quoting the cart's code", async () => {
    await renderForm("quick", [ROOM_A.id, ROOM_B.id]);
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    const posts = bookingPosts();
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe("/api/bookings/group");
    expect(posts[0].body).toMatchObject({ quick: true, easyslip_verified: false });
    expect((posts[0].body?.items as unknown[]).length).toBe(2);
    expect(posts[0].body).not.toHaveProperty("slip_hash");
    expect(text()).toContain("3f2a9c1e");
  });

  it("works from the second choice for a host on both", async () => {
    await renderForm("both");
    await reachPayment();
    await click(buttonByText("quickSubmitAlt"));
    await waitForText("quickPlacedTitle");

    expect(bookingPosts()[0].body).toMatchObject({ quick: true, easyslip_verified: false });
  });

  it("falls back to the host's phone when the homestay has no Facebook link", async () => {
    await renderForm("quick", [ROOM_A.id], { facebook_url: null });
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    expect(document.body.querySelector('a[href^="https://m.me"]')).toBeNull();
    expect(document.body.querySelector('a[href="tel:0812345678"]')).toBeTruthy();
  });

  it("says the host will call when there is neither a link nor a phone", async () => {
    await renderForm("quick", [ROOM_A.id], { facebook_url: null, phone: null });
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    expect(text()).toContain("hostContactNone");
  });

  it("lets go of its own hold once the booking is placed, as the normal flow does", async () => {
    await renderForm("quick");
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    const order = calls.map((c) => `${c.method} ${c.url}`);
    const released = order.indexOf("DELETE /api/bookings/hold");
    expect(released).toBeGreaterThan(order.indexOf("POST /api/bookings"));
    expect(calls[released].body).toMatchObject({ session_id: expect.any(String) });
  });
});

// 2026-12-27: a page opened before the host closed the nights let the guest pay for them, then refused the booking.
describe("when the nights cannot be held for payment", () => {
  const refuseHold = async (error: string, status = 409) => {
    responses["POST /api/bookings/hold"] = () => json({ error }, status);
    await renderForm("normal");
    await toDetails();
    await fillDetails();
    await click(buttonByText("continuePayment"));
    await click(buttonByText("confirmProceed"));
  };

  it("sends the guest back to the dates, and reads the closed nights again, when the host has closed them", async () => {
    await refuseHold("DATES_BLOCKED");
    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("errorDatesUnavailable"));
    await vi.waitFor(() => expect(checkoutState()).toBe("closed"));
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain("amountToTransfer");
  });

  // 2027-01-01: the same page, opened before the host's bookings stopped.
  it("says the homestay has stopped taking bookings, and never shows how to pay", async () => {
    await refuseHold("HOST_BLOCKED", 403);
    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("errorHostStopped"));
    await vi.waitFor(() => expect(checkoutState()).toBe("closed"));
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(text()).not.toContain("amountToTransfer");
  });

  // 2027-01-02: the guest stays on the review, which the refresh brings up to date, and decides again.
  it.each([
    ["the host changed how bookings are taken", "BOOKING_MODE_CHANGED", "errorBookingModeNew"],
    ["the host switched the deposit off", "DEPOSIT_OFF", "errorDepositOff"],
  ])("keeps the guest on the review when %s, and never shows how to pay", async (_label, error, message) => {
    await refuseHold(error, 403);
    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith(message));
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(checkoutState()).toBe("open");
    await vi.waitFor(() => expect(buttonByText("confirmProceed")).toBeTruthy());
    expect(text()).not.toContain("amountToTransfer");
  });

  it("does not reload the page's data when another guest booked them: the availability read covers that", async () => {
    await refuseHold("DATES_UNAVAILABLE");
    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("errorDatesUnavailable"));
    await vi.waitFor(() => expect(checkoutState()).toBe("closed"));
    expect(h.refresh).not.toHaveBeenCalled();
  });
});

// 2027-01-02: the booking routes refused these only after the guest had paid.
describe("what the guest is about to pay, checked again before the QR", () => {
  const PROMO = { id: "promo-1", code: "NOK10", discount_type: "percentage" as const, discount_value: 10, recommender_name: null };
  const valid = { valid: true, code_id: PROMO.id, code: PROMO.code, discount_type: PROMO.discount_type, discount_value: PROMO.discount_value };
  const checks = () => calls.filter((c) => c.url === "/api/promos/validate");
  const holds = () => calls.filter((c) => c.method === "POST" && c.url === "/api/bookings/hold");

  /** From a promo link: the code is applied before the guest has typed a phone or an email. */
  async function toReview(answers: (() => Response)[], over: Parameters<typeof renderForm>[2] = {}) {
    responses["POST /api/promos/validate"] = () => (answers.length > 1 ? answers.shift()! : answers[0])();
    await renderForm("normal", [ROOM_A.id], { initialPromo: PROMO, ...over });
    await toDetails();
    await fillDetails();
    await click(buttonByText("continuePayment"));
  }

  it("asks again with the guest's phone and email, drops a code they already used, and shows the new price", async () => {
    await toReview([() => json(valid), () => json({ valid: false, reason: "ALREADY_USED" })]);
    expect(text()).toContain("confirmProceed ฿1,800");
    await click(buttonByText("confirmProceed"));

    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("errorPromoDropped:promoErrorALREADY_USED"));
    expect(checks()[0].body).not.toHaveProperty("guest_phone");
    expect(checks()[1].body).toMatchObject({ code: "NOK10", guest_phone: "0898765432", guest_email: "guest@example.com" });
    expect(holds()).toHaveLength(0);
    expect(text()).not.toContain("amountToTransfer");
    expect(text()).toContain("confirmProceed ฿2,000");

    // The guest may go on, at the price now on screen and without the code.
    await click(buttonByText("confirmProceed"));
    await waitForText("amountToTransfer");
    expect(checks()).toHaveLength(2);
  });

  it.each([
    ["the code still works", () => json(valid)],
    ["the check itself fails", () => json({ error: "busy" }, 500)],
  ])("goes on to the QR when %s", async (_label, answer) => {
    await toReview([() => json(valid), answer]);
    await click(buttonByText("confirmProceed"));
    await waitForText("amountToTransfer");
    expect(text()).toContain("1,800");
  });

  it("tells the hold which way of booking and paying the guest was shown", async () => {
    await renderForm("normal", [ROOM_A.id], { host: { deposit_amount: 500 } });
    await toDetails();
    await fillDetails();
    await click(buttonByText("continuePayment"));
    await click(buttonByText("payDeposit"));
    await click(buttonByText("confirmProceed"));
    await waitForText("amountToTransfer");
    expect(holds()[0].body).toMatchObject({ booking_mode: "normal", payment_type: "deposit" });
  });

  it("asks for the full price when a saved booking chose a deposit the host no longer takes", async () => {
    await renderForm("quick", []);
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const detail = {
      found: true, phone: "0898765432", check_in: key(day(40)), check_out: key(day(42)),
      guest: { name: "Nok Suwan", email: "guest@example.com", province: "", note: "" },
      lines: [{ room_id: ROOM_A.id, num_guests: 2, tier_ids: [], option_ids: [] }],
      promo_code: null, payment_option: "deposit", subtotal_at_save: 0, saved_at: "",
    };
    await act(async () => void document.dispatchEvent(new CustomEvent("resume-draft", { detail })));
    await waitForText("amountToTransfer");
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");

    expect(holds()[0].body).toMatchObject({ booking_mode: "quick", payment_type: "full" });
    expect(bookingPosts()[0].body).toMatchObject({ payment_type: "full", amount_paid: 2000 });
  });
});

describe("when the server turns a quick booking down", () => {
  const refuse = (status: number, code?: string) => {
    responses["POST /api/bookings"] = () => json(code ? { error: "no", code } : { error: "no" }, status);
  };

  it.each([
    ["too many waiting", 429, "TOO_MANY_PENDING", "errorQuickPendingLimit"],
    ["the host changed the mode", 403, "NORMAL_NOT_ENABLED", "errorBookingModeChanged"],
    ["the host closed quick booking", 403, "QUICK_NOT_ENABLED", "errorBookingModeChanged"],
    ["the house now takes fewer guests", 400, "GUEST_LIMIT", "errorGuestLimit"],
    ["Turnstile rejected the token", 403, "TURNSTILE_FAILED", "errorVerification"],
    ["the host's bookings have stopped", 403, "HOST_BLOCKED", "errorHostStopped"],
    ["the rate limiter", 429, undefined, "errorTooManyRequests"],
  ])("explains %s, and keeps the guest on the payment step", async (_label, status, code, message) => {
    await renderForm("quick");
    await reachPayment();
    refuse(status, code);
    await click(buttonByText("quickSubmit"));

    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith(message));
    expect(text()).not.toContain("quickPlacedTitle");
    expect(buttonByText("quickSubmit")).toBeTruthy();
  });

  it("reports a clash of dates and sends the guest back to choose again", async () => {
    await renderForm("quick");
    await reachPayment();
    refuse(409);
    await click(buttonByText("quickSubmit"));

    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("errorDatesUnavailable"));
    await vi.waitFor(() => expect(checkoutState()).toBe("closed"));
  });

  it("shows a generic error for anything else", async () => {
    await renderForm("quick");
    await reachPayment();
    refuse(500);
    await click(buttonByText("quickSubmit"));

    await vi.waitFor(() => expect(h.toastError).toHaveBeenCalledWith("errorGeneric"));
  });
});

describe("picking up a saved booking in a house that counts adults and children apart", () => {
  const resume = async (counts: object, house: object = {}) => {
    await renderForm("normal", [], { house: { ...GUEST_TYPES, ...house } });
    const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const detail = {
      found: true, phone: "0898765432", check_in: key(day(40)), check_out: key(day(42)),
      guest: { name: "Nok Suwan", email: "guest@example.com", province: "", note: "" },
      lines: [{ room_id: ROOM_A.id, num_guests: 5, tier_ids: [], option_ids: [], ...counts }],
      promo_code: null, payment_option: "full", subtotal_at_save: 0, saved_at: "",
    };
    await act(async () => void document.dispatchEvent(new CustomEvent("resume-draft", { detail })));
  };
  const counts = { adults: 2, children: 2, infants: 1 };

  it("goes on to pay for the same party, at its price", async () => {
    await resume({ counts });
    await waitForText("amountToTransfer");
    expect(text()).toContain("2,600"); // two nights of 1,000 and two older children at 150
    expect(h.toastWarning).not.toHaveBeenCalled();
  });

  it("stops at the houses when the party no longer fits, and says which house to check", async () => {
    await resume({ counts }, { max_guests: 4 });
    await vi.waitFor(() => expect(h.toastWarning).toHaveBeenCalledWith("restoredGuestsChanged:Pine House"));
    expect(checkoutState()).toBe("closed");
    expect(calls.some((c) => c.url === "/api/bookings/hold")).toBe(false);
  });
});

describe("Turnstile for a quick booking", () => {
  it("holds the quick button until the challenge passes, then sends the token", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    await renderForm("quick");
    await reachPayment();

    expect((buttonByText("quickSubmit") as HTMLButtonElement).disabled).toBe(true);

    await click(document.body.querySelector('[data-testid="turnstile"]'));
    expect((buttonByText("quickSubmit") as HTMLButtonElement).disabled).toBe(false);

    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");
    expect(bookingPosts()[0].body).toMatchObject({ turnstile_token: "tok-1" });
  });

  it("stops waiting after a few seconds when the widget never answers, and books without a token", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await renderForm("quick");
      await reachPayment();
      expect((buttonByText("quickSubmit") as HTMLButtonElement).disabled).toBe(true);

      // Cloudflare unreachable: the widget is on screen but never reports back.
      await act(async () => {
        vi.advanceTimersByTime(9000);
      });
      expect((buttonByText("quickSubmit") as HTMLButtonElement).disabled).toBe(false);
      expect(document.body.querySelector('[data-testid="turnstile"]')).toBeNull();

      await click(buttonByText("quickSubmit"));
      await waitForText("quickPlacedTitle");
      expect(bookingPosts()[0].body).not.toHaveProperty("turnstile_token");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not give up while the guest is still within the wait", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await renderForm("quick");
      await reachPayment();
      await act(async () => {
        vi.advanceTimersByTime(5000);
      });
      expect((buttonByText("quickSubmit") as HTMLButtonElement).disabled).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("needs no challenge, and sends no token, when Turnstile is not configured", async () => {
    await renderForm("quick");
    await reachPayment();

    expect(document.body.querySelector('[data-testid="turnstile"]')).toBeNull();
    expect((buttonByText("quickSubmit") as HTMLButtonElement).disabled).toBe(false);
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");
    expect(bookingPosts()[0].body).not.toHaveProperty("turnstile_token");
  });

  it("never loads the widget for a host on the normal flow", async () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    await renderForm("normal");
    await reachPayment();

    expect(document.body.querySelector('[data-testid="turnstile"]')).toBeNull();
  });
});

// ── The normal flow, unchanged ──────────────────────────────────────────────
describe("the slip-verified booking, after the creation code was shared with quick", () => {
  async function uploadAndSubmit() {
    await waitForText("waitingForSlip");

    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(["x"], "slip.jpg", { type: "image/jpeg" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect((buttonByText("submitBooking") as HTMLButtonElement).disabled).toBe(false));
    await click(buttonByText("submitBooking"));
  }

  it("verifies the slip first, then books one house with the slip fields and no quick flag", async () => {
    await renderForm("normal");
    await reachPayment();
    await uploadAndSubmit();
    await waitForText("confirmedTitle");

    const order = calls.map((c) => c.url);
    expect(order.indexOf("/api/verify-slip")).toBeGreaterThan(-1);
    expect(order.indexOf("/api/verify-slip")).toBeLessThan(order.indexOf("/api/bookings"));

    const [post] = bookingPosts();
    expect(post.url).toBe("/api/bookings");
    expect(post.body).toMatchObject({
      slip_hash: "hash-1",
      slip_trans_ref: "TR1",
      payment_slip_url: "pending/x.jpg",
      easyslip_verified: true,
      room_id: "room-a",
    });
    expect(post.body).not.toHaveProperty("quick");
    expect(post.body).not.toHaveProperty("turnstile_token");
    expect(text()).not.toContain("quickPlacedTitle");
  });

  it("books several houses through the cart route the same way", async () => {
    await renderForm("both", [ROOM_A.id, ROOM_B.id]);
    await reachPayment();
    await uploadAndSubmit();
    await waitForText("confirmedTitle");

    const [post] = bookingPosts();
    expect(post.url).toBe("/api/bookings/group");
    expect(post.body).toMatchObject({ slip_hash: "hash-1", easyslip_verified: true });
    expect(post.body).not.toHaveProperty("quick");
  });

  it("records a slip EasySlip could not verify as the pending outcome, not as a quick booking", async () => {
    responses["POST /api/verify-slip"] = () => json({ verified: false, slip_hash: "hash-2", payment_slip_url: null });
    await renderForm("normal");
    await reachPayment();
    await uploadAndSubmit();
    await waitForText("confirmedTitlePending");

    expect(bookingPosts()[0].body).toMatchObject({ easyslip_verified: false, slip_hash: "hash-2" });
    expect(bookingPosts()[0].body).not.toHaveProperty("quick");
    expect(text()).not.toContain("quickPlacedTitle");
  });

  // The host checks these by hand: the end page says who to ask if no email comes.
  it("points a guest with a pending booking to the host, with the booking code", async () => {
    responses["POST /api/verify-slip"] = () => json({ verified: false, slip_hash: "hash-2", payment_slip_url: null });
    await renderForm("normal");
    await reachPayment();
    await uploadAndSubmit();
    await waitForText("confirmedTitlePending");
    expect(text()).toContain("pendingContactHint");
    expect(document.body.querySelector('[data-checkout] a[href="https://m.me/ingkhoacamp"]')).toBeTruthy();
  });

  it("leaves that line off a booking the slip check already confirmed", async () => {
    await renderForm("normal");
    await reachPayment();
    await uploadAndSubmit();
    await waitForText("confirmedTitle");
    expect(text()).not.toContain("pendingContactHint");
  });

  // Bangkok Bank slips stay SLIP_PENDING for minutes. Asking the guest to wait and retry ran
  // the 10-minute hold out on guests who had paid, so the host checks these by hand instead.
  it("sends a Bangkok Bank slip EasySlip has not read yet to the host as a pending booking", async () => {
    responses["POST /api/verify-slip"] = () =>
      json({ verified: false, slip_pending: true, reason: "SLIP_PENDING", slip_hash: "hash-bbl", payment_slip_url: "pending/bbl.jpg" });
    await renderForm("normal");
    await reachPayment();
    await uploadAndSubmit();
    await waitForText("confirmedTitlePending");

    expect(bookingPosts()).toHaveLength(1);
    expect(bookingPosts()[0].body).toMatchObject({
      easyslip_verified: false,
      slip_hash: "hash-bbl",
      payment_slip_url: "pending/bbl.jpg",
    });
    expect(bookingPosts()[0].body).not.toHaveProperty("quick");
    expect(text()).not.toContain("errorSlipPending");
  });
});

// ── A refused slip says why, in the upload card ─────────────────────────────
describe("a refused slip", () => {
  const alertText = () => document.body.querySelector('[data-checkout] [role="alert"]')?.textContent ?? null;
  async function attach(name = "slip.jpg") {
    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], name, { type: "image/jpeg" })], configurable: true });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await vi.waitFor(() => expect((buttonByText("submitBooking") as HTMLButtonElement).disabled).toBe(false));
  }
  async function submit() {
    await waitForText("waitingForSlip");
    await attach();
    await click(buttonByText("submitBooking"));
  }

  it("says a slip was already used, in the card and not in a passing toast, and books nothing", async () => {
    responses["POST /api/verify-slip"] = () => json({ duplicate: true }, 409);
    await renderForm("normal");
    await reachPayment();
    await submit();
    await vi.waitFor(() => expect(alertText()).toBe("errorDuplicateSlip"));
    expect(h.toastError).not.toHaveBeenCalledWith("errorDuplicateSlip");
    expect(bookingPosts()).toHaveLength(0);
  });

  it("says verification failed, and the message goes once the guest picks another slip", async () => {
    responses["POST /api/verify-slip"] = () => json({ error: "boom" }, 500);
    await renderForm("normal");
    await reachPayment();
    await submit();
    await vi.waitFor(() => expect(alertText()).toBe("errorSlipVerifyFailed"));
    await attach("another.jpg");
    expect(alertText()).toBeNull();
  });

  // A slip EasySlip has checked once is a duplicate forever: the guest may have paid
  // for this very booking, so the slip stays to send on, with the host one tap away.
  it("keeps a used slip on screen and points the guest to the host with it", async () => {
    responses["POST /api/verify-slip"] = () => json({ duplicate: true }, 409);
    await renderForm("normal");
    await reachPayment();
    await submit();
    await vi.waitFor(() => expect(alertText()).toBe("errorDuplicateSlip"));
    expect(document.body.querySelector('[data-checkout] img[alt="slipPreview"]')).toBeTruthy();
    // The host line under the alert, not only the payment step's own contact line at the bottom.
    expect(text()).toContain("duplicateSlipContact");
  });
});

// ── Paid, but no booking ────────────────────────────────────────────────────
// The slip passed, then saving the booking failed. Retrying could only meet EasySlip's
// duplicate flag, and a new QR invites a second transfer, so the guest gets an end page:
// the money arrived, don't transfer again, send the slip to the host.
describe("a slip that passed the check but booked nothing", () => {
  const paidView = () => document.body.querySelector('[data-testid="paid-not-booked"]');
  async function submitSlip() {
    await waitForText("waitingForSlip");
    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "slip.jpg", { type: "image/jpeg" })], configurable: true });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await vi.waitFor(() => expect((buttonByText("submitBooking") as HTMLButtonElement).disabled).toBe(false));
    await click(buttonByText("submitBooking"));
    await vi.waitFor(() => expect(paidView()).toBeTruthy());
  }

  it("says the payment arrived and not to transfer again when the booking could not be saved", async () => {
    responses["POST /api/bookings"] = () => json({ error: "boom" }, 500);
    await renderForm("normal");
    await reachPayment();
    await submitSlip();

    expect(paidView()!.textContent).toContain("paidNotBookedTitle");
    expect(paidView()!.textContent).toContain("paidNotBookedDesc");
    expect(paidView()!.textContent).toContain("transferRef:TR1");
    expect(paidView()!.querySelector('a[href="https://m.me/ingkhoacamp"]')).toBeTruthy();
    expect(h.toastError).not.toHaveBeenCalled();
    // Nothing on screen invites a second try or a second transfer, and no clock says "pay within".
    expect(buttonByText("submitBooking")).toBeUndefined();
    expect(text()).not.toContain("amountToTransfer");
    expect(document.body.querySelector('[role="timer"]')).toBeNull();
    expect(document.body.querySelector('[data-checkout] button[aria-label="back"]')).toBeNull();
  });

  it("says the same when the connection drops while the booking is saved", async () => {
    responses["POST /api/bookings"] = () => { throw new TypeError("Failed to fetch"); };
    await renderForm("normal");
    await reachPayment();
    await submitSlip();
    expect(paidView()!.textContent).toContain("paidNotBookedDesc");
  });

  it("stays on the payment step when the house was taken after the slip passed, instead of sending a paid guest to new dates", async () => {
    responses["POST /api/bookings"] = () => json({ error: "taken" }, 409);
    await renderForm("normal");
    await reachPayment();
    await submitSlip();

    expect(paidView()!.textContent).toContain("paidNotBookedTakenDesc");
    expect(checkoutState()).toBe("open");
    expect(h.toastError).not.toHaveBeenCalledWith("errorDatesUnavailable");
  });

  it("leaves no reference line when EasySlip returned none", async () => {
    responses["POST /api/verify-slip"] = () => json({ verified: true, slip_hash: "hash-3", slip_trans_ref: null, payment_slip_url: "pending/y.jpg" });
    responses["POST /api/bookings"] = () => json({ error: "boom" }, 500);
    await renderForm("normal");
    await reachPayment();
    await submitSlip();
    expect(paidView()!.textContent).not.toContain("transferRef");
  });
});

// ── The hold running out ────────────────────────────────────────────────────
// Every host mode gets the same expired page: the houses are released, and a guest who
// may already have transferred is pointed at the host.
describe("when the 10-minute hold runs out on the payment step", () => {
  it("shows the expired page with the host's contact to a quick host's guest", async () => {
    holdMs = 1500;
    await renderForm("quick");
    await reachPayment();

    await waitForText("quickExpiredTitle", 5000);
    expect(text()).toContain("holdExpiredReleased");
    expect(document.body.querySelector('a[href="https://m.me/ingkhoacamp"]')).toBeTruthy();
    expect(buttonByText("quickSubmit")).toBeUndefined();
  });

  it("does the same for a host on both", async () => {
    holdMs = 1500;
    await renderForm("both");
    await reachPayment();
    await waitForText("quickExpiredTitle", 5000);
  });

  it("does the same on the normal flow, where a guest may also have transferred already", async () => {
    holdMs = 1500;
    await renderForm("normal");
    await reachPayment();

    await waitForText("quickExpiredTitle", 5000);
    expect(buttonByText("submitBooking")).toBeUndefined();
  });

  it("still books for a guest whose slip was being checked when the time ran out, on the hold the server keeps", async () => {
    holdMs = 2500;
    responses["POST /api/verify-slip"] = async () => {
      await new Promise((r) => setTimeout(r, 3000));
      return json({ verified: true, slip_hash: "hash-1", slip_trans_ref: "TR1", payment_slip_url: "pending/x.jpg", easyslip_response: { ok: true } });
    };
    await renderForm("normal");
    await reachPayment();
    await waitForText("waitingForSlip");
    const input = document.body.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File(["x"], "slip.jpg", { type: "image/jpeg" })], configurable: true });
    await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    await vi.waitFor(() => expect((buttonByText("submitBooking") as HTMLButtonElement).disabled).toBe(false));
    await click(buttonByText("submitBooking"));
    await waitForText("confirmedTitle", 6000);

    // The server needs this session's id to keep its hold, and nothing let go of it before the booking was made.
    const sent = (key: string) => calls.findIndex((c) => `${c.method} ${c.url}` === key);
    expect(calls[sent("POST /api/verify-slip")].body!.session_id).toBe(calls[sent("POST /api/bookings/hold")].body!.session_id);
    // And the homestay, to refuse the slip before EasySlip once its bookings have stopped.
    expect(calls[sent("POST /api/verify-slip")].body!.homestay_id).toBe(HOMESTAY.id);
    const released = sent("DELETE /api/bookings/hold");
    expect(released === -1 || released > sent("POST /api/bookings")).toBe(true);
  }, 15_000);

  it("starts over from the dates", async () => {
    holdMs = 1500;
    await renderForm("normal");
    await reachPayment();
    await waitForText("quickExpiredTitle", 5000);

    await click(buttonByText("chooseDifferentDates"));
    expect(document.body.querySelector("[data-checkout]")?.getAttribute("data-checkout")).toBe("closed");
  });
});

// ── The review page ─────────────────────────────────────────────────────────
describe("consent, on the details page as in the prototype", () => {
  it("lets the guest on from the cart without it, and holds the review back until it is ticked", async () => {
    await renderForm("normal");
    await openDetails();
    await fillDetails();
    const review = buttonByText("continuePayment") as HTMLButtonElement;
    expect(review.disabled).toBe(true);
    expect(text()).toContain("consentRequired");

    await click(document.body.querySelector('[data-checkout] input[type="checkbox"]'));
    expect(review.disabled).toBe(false);
  });
});

describe("the review page, between the guest's details and the hold", () => {
  it("shows the house, the guest and the price, and holds nothing until the guest confirms", async () => {
    await renderForm("normal");
    await toDetails();
    await fillDetails();
    await click(buttonByText("continuePayment"));

    expect(text()).toContain("confirmTitle");
    expect(text()).toContain(ROOM_A.name);
    expect(text()).toContain("Nok Suwan");
    expect(text()).toContain("฿2,000");
    expect(calls.some((c) => c.url === "/api/bookings/hold")).toBe(false);
  });

  it("goes back to the form to edit the details", async () => {
    await renderForm("normal");
    await toDetails();
    await fillDetails();
    await click(buttonByText("continuePayment"));
    await click(buttonByText("confirmEdit"));

    expect(document.body.querySelector("#bk-name")).toBeTruthy();
  });
});

describe("checkout overlay (steps 2–3)", () => {
  const shell = () => document.body.querySelector<HTMLElement>("[data-checkout]")!;

  it("opens the guest details full screen and closes back to the houses on Back", async () => {
    const heading = Object.assign(document.createElement("h2"), { id: "rooms-heading", tabIndex: -1 });
    heading.scrollIntoView = vi.fn();
    document.body.append(heading);
    await renderForm("normal");
    expect(shell().dataset.checkout).toBe("closed");
    await openDetails();
    expect(shell().dataset.checkout).toBe("open");
    expect(shell().className).toContain("fixed");
    expect(shell().getAttribute("role")).toBe("dialog");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.activeElement).toBe(shell());

    await click(document.body.querySelector('[data-checkout] button[aria-label="back"]'));
    expect(shell().dataset.checkout).toBe("closed");
    expect(document.documentElement.style.overflow).toBe("");
    // There is no cart: Back lands on the houses, where the chosen ones show on their cards.
    await act(() => new Promise((r) => setTimeout(r, 60)));
    expect(heading.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(heading);
    heading.remove();
  });

  it("takes the rest of the page out of the tab order while open, and gives it back on close", async () => {
    // The real page: the booking section inside <main>, beside the houses.
    const main = document.createElement("main");
    const behind = document.createElement("section");
    document.body.append(main);
    main.append(behind, container);
    await renderForm("normal");
    await toDetails();
    expect(behind.inert).toBe(true);
    expect(shell().inert).toBe(false);

    await click(document.body.querySelector('[data-checkout] button[aria-label="back"]'));
    expect(behind.inert).toBe(false);
  });

  // The site header's name link, menu and TH/EN left mid-payment without the leave dialog,
  // and Tab walked out of the checkout into them and into the footer.
  it("hides the site header and shuts the footer out while open, and tells assistive tech it is modal", async () => {
    const page = document.createElement("div");
    const header = document.createElement("nav");
    header.dataset.siteHeader = "";
    const main = document.createElement("main");
    const footer = document.createElement("footer");
    page.append(header, main, footer);
    document.body.append(page);
    main.append(container);
    await renderForm("normal");
    await toDetails();
    expect(header.hidden).toBe(true);
    expect(footer.inert).toBe(true);
    expect(shell().getAttribute("aria-modal")).toBe("true");
    // Nothing sits above it any more: the checkout starts at the top of the screen.
    expect(shell().className).toContain("top-0");

    await click(document.body.querySelector('[data-checkout] button[aria-label="back"]'));
    expect(header.hidden).toBe(false);
    expect(footer.inert).toBe(false);
    expect(shell().hasAttribute("aria-modal")).toBe(false);
  });

  it("stays open through the payment step", async () => {
    await renderForm("normal");
    await reachPayment();
    expect(shell().dataset.checkout).toBe("open");
    expect(buttonByText("submitBooking")).toBeTruthy();
  });

  it("shows the done page in the overlay once the booking is placed; its main link goes to the homestay page and forgets the stay", async () => {
    await renderForm("quick");
    await reachPayment();
    await click(buttonByText("quickSubmit"));
    await waitForText("quickPlacedTitle");
    expect(shell().dataset.checkout).toBe("open");
    expect(text()).toContain("doneNextSteps");

    const home = [...document.body.querySelectorAll("a")].find((a) => a.textContent === "backToHomestay")!;
    expect(home.getAttribute("href")).toBe(`/${HOMESTAY.slug}`);
    expect(sessionStorage.getItem(savedStayKey(HOMESTAY.id))).not.toBeNull();
    home.addEventListener("click", (e) => e.preventDefault()); // keep the test document
    await click(home);
    // Else /book in this tab would bring back the stay just booked.
    expect(sessionStorage.getItem(savedStayKey(HOMESTAY.id))).toBeNull();
  });
});

// ── No cart card on the page: the cart dialog starts checkout ───────────────
describe("starting checkout from the cart", () => {
  it("shows no second copy of the cart on the page", async () => {
    await renderForm("normal");
    expect(text()).not.toContain("yourBooking");
    expect(text()).not.toContain("continueDetails");
    expect(document.body.querySelector("[data-checkout]")!.className).toContain("hidden");
  });

  it("does not start while bookings are off", async () => {
    await renderForm("normal", [ROOM_A.id], { bookingDisabled: true });
    await proceed();
    expect(checkoutState()).toBe("closed");
  });

  // The header cart stays reachable above the overlay; its button must not pull a paying guest back.
  it("leaves a checkout under way where it is", async () => {
    await renderForm("normal");
    await reachPayment();
    await proceed();
    expect(buttonByText("submitBooking")).toBeTruthy();
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/api/bookings/hold")).toBe(false);
  });

  it("offers the how-to-book guide inside the steps, not on the page", async () => {
    await renderForm("normal");
    expect(buttonByText("reopen")).toBeUndefined();
    await openDetails();
    expect(document.body.querySelector("[data-checkout]")!.textContent).toContain("reopen");
  });
});

// ── Back's leave warning ────────────────────────────────────────────────────
describe("the leave warning", () => {
  const leaveDialog = () => document.body.querySelector<HTMLElement>('[data-testid="leave-dialog"]');
  const back = async () => {
    await act(async () => void window.dispatchEvent(new PopStateEvent("popstate")));
    await vi.waitFor(() => expect(leaveDialog()).not.toBeNull());
  };

  // Regression (f12e21e): the stay kept for a refresh outlived "ออกและล้างข้อมูล".
  it("leave-and-clear forgets the stay kept for a refresh", async () => {
    await renderForm("normal");
    await vi.waitFor(() => expect(sessionStorage.getItem("pn_stay:homestay-1")).not.toBeNull());
    await back();
    await act(async () => void buttonByText("leave-and-clear")!.click());
    expect(sessionStorage.getItem("pn_stay:homestay-1")).toBeNull();
  });

  // Regression (f12e21e): on the payment step a step back releases the hold, so it must not be the main action.
  it("marks the step back as releasing the hold on the payment step", async () => {
    await renderForm("normal");
    await reachPayment();
    await back();
    expect(leaveDialog()!.dataset.releasesHold).toBe("true");
  });

  it("does not on the guest details step, where nothing is held", async () => {
    await renderForm("normal");
    await openDetails();
    await back();
    expect(leaveDialog()!.dataset.releasesHold).toBe("false");
  });
});

// ── Dates read day first in Thai ────────────────────────────────────────────
describe("dates in Thai", () => {
  it("writes the stay day first in the leave-booking warning", async () => {
    pinToday();
    await renderForm("normal");
    await act(async () => void window.dispatchEvent(new PopStateEvent("popstate")));
    await vi.waitFor(() => expect(document.body.querySelector('[data-testid="leave"]')).not.toBeNull());
    expect(document.body.querySelector('[data-testid="leave"]')!.textContent).toBe("2 – 4 ก.พ.");
  });
});

// ── What the checkout names (clarify round 2026-12-16) ─────────────────────────
describe("the checkout names the stay", () => {
  const header = () => document.body.querySelector<HTMLElement>("[data-checkout] p.truncate")!;

  it("leads the header with the dates and nights, then the house; the homestay's name only from tablets up", async () => {
    pinToday();
    await renderForm("normal");
    await openDetails();
    const wide = header().querySelector("span.hidden")!;
    expect(wide.className).toContain("md:inline");
    expect(wide.textContent).toBe(`${HOMESTAY.name} · `);
    const phone = header().textContent!.slice(wide.textContent!.length);
    expect(phone).toBe("2 – 4 ก.พ. · 2 nights · Pine House");
  });

  it("counts the houses when there are several", async () => {
    await renderForm("normal", [ROOM_A.id, ROOM_B.id]);
    await openDetails();
    expect(header().textContent!.endsWith("2 nights · roomsCount:2")).toBe(true);
  });

  it("shows the house and the total above the guest details, and marks the province optional", async () => {
    await renderForm("normal");
    await toDetails();
    const row = document.body.querySelector('[data-testid="details-stay"]')!;
    expect(row.textContent).toContain("Pine House");
    expect(row.textContent).toContain("stayTotal ฿2,000");
    expect(document.body.querySelector('label[for="bk-province"]')!.textContent).toBe("provinceField");
  });

  it("says under 'confirm and pay' that pressing it holds the house for 10 minutes", async () => {
    await renderForm("normal");
    await toDetails();
    await fillDetails();
    await click(buttonByText("continuePayment"));
    expect(buttonByText("confirmProceed")!.nextElementSibling!.textContent).toBe("holdNote");
  });

  it("names the stay under the amount to transfer, and the PromptPay name as the host's", async () => {
    await renderForm("normal");
    await reachPayment();
    expect(document.body.querySelector('[data-testid="payment-stay"]')!.textContent!.endsWith("2 nights · Pine House")).toBe(true);
    expect(text()).toContain(`promptpayHost:${makeHost().name}`);
  });
});
