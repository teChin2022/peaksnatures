import { describe, expect, it } from "vitest";
import { directionsUrl, isMapEmbedUrl } from "@/lib/map-links";

// The shape Google Maps' Share → Embed a map gives (dashboard hint): the viewport's centre is !2d<lng>!3d<lat>.
const EMBED =
  "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3773.2!2d98.8812345!3d19.1234567!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x30da1!2z4Lia!5e0!3m2!1sth!2sth!4v1700000000000!5m2!1sth!2sth";
const DIR = "https://www.google.com/maps/dir/?api=1&destination=";

// Re-critique 2026-12-16 (F2): the landing embedded whatever the host saved. A share link (maps.app.goo.gl, /maps/place)
// is refused by Google in a frame and by the CSP (frame-src www.google.com/maps/embed), leaving a blank box.
describe("isMapEmbedUrl", () => {
  it("accepts Google Maps' own embed links only", () => {
    expect(isMapEmbedUrl(EMBED)).toBe(true);
    expect(isMapEmbedUrl("  " + EMBED + " ")).toBe(true);
  });

  it("refuses share links, place pages, look-alike hosts, other schemes and nothing", () => {
    for (const url of [
      "https://maps.app.goo.gl/AbCdEf123",
      "https://www.google.com/maps/place/Baan/@19.1,98.8,15z",
      "https://goo.gl/maps/xyz",
      "http://www.google.com/maps/embed?pb=!1m18",
      "https://www.google.com.evil.example/maps/embed?pb=1",
      "https://evil.example/?u=https://www.google.com/maps/embed",
      "https://www.google.com/maps/embedded",
      "javascript:alert(1)",
      "",
      null,
      undefined,
    ]) {
      expect(isMapEmbedUrl(url), String(url)).toBe(false);
    }
  });
});

describe("directionsUrl", () => {
  it("leads to the embed's own pin, so directions match the map the guest sees", () => {
    expect(directionsUrl(EMBED, "บ้านม่อนเงาะ จ.เชียงใหม่")).toBe(`${DIR}19.1234567%2C98.8812345`);
  });

  it("reads negative coordinates", () => {
    expect(directionsUrl("https://www.google.com/maps/embed?pb=!1m3!1d1000!2d-0.1276!3d-51.5072!2m3", "")).toBe(`${DIR}-51.5072%2C-0.1276`);
  });

  it("falls back to the address when the map has no coordinates or there is no map", () => {
    const address = "บ้านม่อนเงาะ ต.เมืองก๋าย อ.แม่แตง จ.เชียงใหม่";
    expect(directionsUrl("https://www.google.com/maps/embed?pb=!1m10!1m8", address)).toBe(`${DIR}${encodeURIComponent(address)}`);
    expect(directionsUrl(null, `  ${address} `)).toBe(`${DIR}${encodeURIComponent(address)}`);
  });

  it("offers nothing without a map pin or an address", () => {
    expect(directionsUrl(null, "  ")).toBeNull();
  });
});
