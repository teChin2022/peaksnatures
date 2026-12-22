import { act, createElement, useEffect, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import { BookingCartProvider, useBookingCart, type BookedRange, type BookingCartValue, type BookingCatalog } from "@/components/booking/booking-cart-context";
import type { Room, RoomGuestPricing, RoomOption } from "@/types/database";

/** For DOM tests of /book: the page's pieces inside the real cart provider, over a made-up catalog. */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** next-intl returning keys: `t("a", { n: 2 })` reads "a:2". Pass to vi.mock("next-intl", ...). */
export const intlKeys = (locale: () => string = () => "th") => ({
  useTranslations: () =>
    Object.assign((key: string, values?: Record<string, unknown>) => (values ? `${key}:${Object.values(values).join(",")}` : key), {
      rich: (key: string) => key,
    }),
  useLocale: locale,
});

export const house = (id: string, over: Partial<Room> = {}) =>
  ({ id, homestay_id: "h1", name: `Baan ${id}`, description: null, price_per_night: 1500, max_guests: 4, quantity: 1, images: [`/${id}-1.jpg`, `/${id}-2.jpg`], is_active: true, ...over }) as Room;
export const tier = (id: string, room: string, surcharge: number, adults = 2, children = 0) =>
  ({ id, room_id: room, label: null, adults, children, surcharge, sort_order: surcharge }) as unknown as RoomGuestPricing;
export const option = (id: string, room: string, price: number, pricing_type: "per_night" | "per_time" = "per_night") =>
  ({ id, room_id: room, name: `Option ${id}`, price, pricing_type }) as unknown as RoomOption;
export const booked = (room_id: string, check_in: string, check_out: string): BookedRange => ({ room_id, check_in, check_out }) as BookedRange;

type ProviderProps = Parameters<typeof BookingCartProvider>[0];

export function mountInCart() {
  let root: Root;
  const box = document.createElement("div");
  const state = { cart: null as unknown as BookingCartValue };
  const keep = (value: BookingCartValue) => {
    state.cart = value;
  };
  function Probe({ onCart }: { onCart: (value: BookingCartValue) => void }) {
    const value = useBookingCart();
    useEffect(() => onCart(value));
    return null;
  }
  const open = () => {
    document.body.append(box);
    root = createRoot(box);
  };
  // The provider refreshes availability on mount; never answering keeps the catalog's.
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  open();
  return {
    box,
    get cart() {
      return state.cart;
    },
    render(catalog: Partial<BookingCatalog> & { rooms: Room[] }, ...children: ReactNode[]) {
      const full = { seasonalPrices: [], specialPrices: [], roomOptions: [], guestPricing: [], blockedDates: [], bookedRanges: [], ...catalog };
      act(() => root.render(createElement(BookingCartProvider, { catalog: full, homestayId: "h1" } as unknown as ProviderProps, createElement(Probe, { onCart: keep }), ...children)));
    },
    /** A stay by its days: ("2026-12-20", "2026-12-22"), a check-in alone, or none. */
    stay(from?: string, to?: string) {
      const day = (s: string) => new Date(`${s}T00:00:00`);
      act(() => state.cart.setDates(from ? { from: day(from), to: to ? day(to) : undefined } : undefined));
    },
    button(text: string | RegExp) {
      const name = (b: Element) => b.getAttribute("aria-label") ?? b.textContent?.trim() ?? "";
      return [...document.body.querySelectorAll<HTMLButtonElement>("button")].find((b) => (typeof text === "string" ? name(b) === text : text.test(name(b))));
    },
    click(el: Element | null | undefined) {
      if (!el) throw new Error("nothing to click");
      act(() => (el as HTMLElement).click());
    },
    /** A page refresh: everything is mounted again. */
    reload() {
      act(() => root.unmount());
      root = createRoot(box);
    },
    unmount() {
      act(() => root.unmount());
      document.body.innerHTML = "";
      sessionStorage.clear();
      vi.unstubAllGlobals();
    },
  };
}
