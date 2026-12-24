import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { slipUploadPath } from "@/lib/slip-upload";

const h = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("@/app/[slug]/tool-page", () => ({ getLocalizedToolHomestay: h.find }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key: string) => key }));
vi.mock("@/components/language-switcher-icon", () => ({ LanguageSwitcherIcon: () => null }));
vi.mock("next/image", () => ({ default: ({ src, alt }: { src: string; alt: string }) => createElement("img", { src, alt }) }));
vi.mock("./slip-uploader", () => ({ SlipUploader: ({ sessionId }: { sessionId: string }) => createElement("i", null, `uploader:${sessionId}`) }));

import UploadSlipPage from "./page";

const SESSION = "3f2a9c1e-0000-4000-8000-123456789abc";
const open = async (query: { h?: string | string[] }) =>
  renderToStaticMarkup(await UploadSlipPage({ params: Promise.resolve({ sessionId: SESSION }), searchParams: Promise.resolve(query) }));

beforeEach(() => {
  h.find.mockReset();
  h.find.mockResolvedValue({ homestay: { name: "Baan Doi", hero_image_url: "/doi.jpg" }, host: { promptpay_id: "0812345678" } });
});

describe("/upload-slip/[sessionId]", () => {
  it("shows the homestay the QR link names, looked up by its address", async () => {
    const url = new URL(slipUploadPath(SESSION, "baan-doi"), "https://example.com");
    expect(url.pathname).toBe(`/upload-slip/${SESSION}`);
    const html = await open(Object.fromEntries(url.searchParams));
    expect(h.find).toHaveBeenCalledWith("baan-doi");
    expect(html).toContain("Baan Doi");
    expect(html).toContain("/doi.jpg");
    expect(html).toContain(`uploader:${SESSION}`);
    // The row is read with the service role: nothing of the host's reaches the page.
    expect(html).not.toContain("0812345678");
  });

  // Hosts paying the platform (wallet, invoices) open the same page with no homestay in the link.
  it("works without a homestay, and for an address that matches none", async () => {
    expect(await open({})).toContain(`uploader:${SESSION}`);
    expect(h.find).not.toHaveBeenCalled();

    h.find.mockResolvedValue(null);
    const html = await open({ h: "gone" });
    expect(html).toContain(`uploader:${SESSION}`);
    expect(html).not.toContain("gone");
  });

  it.each([["<script>alert(1)</script>"], ["Win a prize: call 0999999999"], ["../admin"], ["a".repeat(101)], [["baan", "doi"]]])(
    "neither looks up nor shows what is not an address (%s)",
    async (value) => {
      const html = await open({ h: value });
      expect(h.find).not.toHaveBeenCalled();
      expect(html).not.toContain(String(value));
      expect(html).toContain(`uploader:${SESSION}`);
    },
  );
});
