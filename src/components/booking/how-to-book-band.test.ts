import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-intl/server", () => ({
  getTranslations: async () => Object.assign((key: string, values?: Record<string, unknown>) => (values ? `${key}:${Object.values(values).join(",")}` : key), { rich: (key: string) => key }),
}));

import { HowToBookBand } from "@/components/booking/how-to-book-band";

const html = async (over: Partial<Parameters<typeof HowToBookBand>[0]> = {}) =>
  renderToStaticMarkup(await HowToBookBand({ imageUrl: "/a.jpg", checkInTime: "14:00", checkOutTime: "11:00", cancellationDays: 3, quickOnly: false, ...over }));

describe("HowToBookBand", () => {
  it("lists the stay times and the cancellation window", async () => {
    const out = await html();
    expect(out).toContain("checkInTime:14:00");
    expect(out).toContain("checkOutTime:11:00");
    expect(out).toContain("cancellationPolicyNote:3");
  });

  it("with no cancellation window, says to contact the host and promises nothing", async () => {
    const out = await html({ cancellationDays: 0 });
    expect(out).toContain("cancellationNone");
    expect(out).not.toContain("cancellationPolicyNote");
  });

  it("leaves out stay times the host left empty, and the photo when there is none", async () => {
    const out = await html({ checkInTime: null, checkOutTime: null, imageUrl: null });
    expect(out).not.toMatch(/check(In|Out)Time/);
    expect(out).not.toContain("<img");
  });

  it("promises an automatic check only for hosts who have one", async () => {
    expect(await html()).toContain("paymentStepAutoConfirm");
    const quick = await html({ quickOnly: true });
    expect(quick).toContain("how3Quick");
    expect(quick).toContain("paymentStepHostConfirms");
    expect(quick).not.toContain("paymentStepAutoConfirm");
  });
});
