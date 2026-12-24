import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KeepWords } from "@/components/booking/keep-words";
import th from "../../../messages/th.json";

const html = (text: string) => renderToStaticMarkup(createElement(KeepWords, null, text));
const whole = (text: string) => [...html(text).matchAll(/<span class="whitespace-nowrap">(.*?)<\/span>/g)].map((m) => m[1]);

describe("KeepWords", () => {
  it("keeps a phrase, a date and an amount on one line each", () => {
    expect(whole("รอเจ้าของที่พักอนุมัติเปลี่ยนวันเป็น 28 ธ.ค. 2569 → 29 ธ.ค. 2569")).toEqual(["28 ธ.ค. 2569", "29 ธ.ค. 2569"]);
    expect(whole(th.bookingSearch.noRefundWarning.replace("{amount}", "1,600"))).toEqual(["ไม่คืนเงินส่วนต่าง ฿1,600"]);
    expect(whole(th.errorPage.description)).toEqual(["ลองอีกครั้ง หรือกลับไปหน้าหลัก"]);
    expect(whole(th.bookingSearch.noResults)).toEqual(["กรุณาตรวจสอบข้อมูล", "และลองใหม่อีกครั้ง"]);
  });

  it("never drops or adds a letter", () => {
    for (const text of [th.bookingSearch.noResults, th.bookingSearch.crossBookedDesc, th.slipUpload.nextDesc, "Nothing here"]) {
      expect(html(text).replace(/<[^>]+>/g, "")).toBe(text);
    }
  });
});
