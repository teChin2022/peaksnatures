import { describe, expect, it } from "vitest";
import {
  cancelledEmail,
  checkingEmail,
  confirmedEmail,
  movedEmail,
  notMovedEmail,
  quickEmail,
  type GuestEmailStay,
} from "@/lib/guest-emails";
import { SITE_URL } from "@/lib/seo";
import { makeHomestay } from "../../test/fixtures/db";

const house = { name: "บ้านสน", checkIn: "2027-01-16", checkOut: "2027-01-18", nights: 2, guests: 2, guestsLabel: null, options: [], price: 3000 };
const stay = (over: Partial<GuestEmailStay> = {}): GuestEmailStay => ({
  isTh: true,
  homestay: makeHomestay(),
  name: "ดอยอินทนนท์",
  location: "เชียงใหม่",
  hostPhone: "0812345678",
  guestName: "นภา",
  code: "abcd1234",
  houses: [house],
  total: 3000,
  discount: 0,
  paid: 1000,
  ...over,
});
const two = [house, { ...house, name: "บ้านไผ่", price: 1500 }];
const site = `${SITE_URL}/doi-inthanon-retreat`;

const read = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
const same = { oldCheckIn: house.checkIn, oldCheckOut: house.checkOut, extraPaid: 0, hasPayment: true };

describe("what each guest email leads with", () => {
  it("confirmed: when to come, the way in, and what is left to pay", () => {
    const html = confirmedEmail(stay());
    expect(read(html)).toContain("แล้วพบกัน วันเสาร์ที่ 16 ม.ค.");
    expect(read(html)).toContain("ตั้งแต่ 14:00 น.");
    expect(read(html)).toContain("ชำระแล้ว ฿1,000 ชำระเมื่อเข้าพัก ฿2,000");
    expect(hrefs(html)[0]).toBe(`${site}/check-in-out`);
  });

  it("checking: not to transfer again, and never that the money was received", () => {
    expect(read(checkingEmail(stay()))).toContain("ไม่ต้องโอนซ้ำ");
    expect(read(checkingEmail(stay()))).not.toContain("ชำระแล้ว");
    expect(read(checkingEmail(stay({ isTh: false })))).not.toContain("Paid");
  });

  it("quick: the amount and the code to quote", () => {
    const text = read(quickEmail(stay(), 1000));
    expect(text).toContain("ยอดที่ต้องโอน ฿1,000");
    expect(text).toContain("รหัสจอง abcd1234");
    expect(text).toContain("ชำระเมื่อเข้าพัก ฿2,000");
  });

  // The host decides on money outside the system, so the email must not promise any.
  it.each([true, false])("cancelled (Thai: %s): who to ask about the money, with no promise of a refund", (isTh) => {
    const html = cancelledEmail(stay({ isTh }), "ปิดปรับปรุง");
    expect(read(html)).not.toMatch(/คืนเงิน|refund/i);
    expect(read(html)).toContain("ปิดปรับปรุง");
    expect(hrefs(html).slice(0, 2)).toEqual(["tel:0812345678", site]);
  });
});

describe("missing details leave no holes", () => {
  const bare = stay({ hostPhone: " ", homestay: makeHomestay({ location: "", check_in_time: "", check_out_time: "", hero_image_url: null }), location: "" });
  it.each([
    ["confirmed", confirmedEmail(bare)],
    ["checking", checkingEmail(bare)],
    ["quick", quickEmail(bare, 1000)],
    ["cancelled", cancelledEmail(bare)],
    ["moved", movedEmail(bare, { ...same, oldCheckIn: "2027-01-09" })],
    ["not moved", notMovedEmail(bare, { checkIn: "2027-01-23", checkOut: "2027-01-25" })],
  ])("%s without a phone, photo, address or times", (_name, html) => {
    expect(html).not.toMatch(/undefined|null|NaN|Invalid/);
    expect(html).not.toContain("tel:");
    expect(html).not.toContain("<img");
    expect(read(html)).not.toMatch(/ตั้งแต่ น\.|ก่อน น\./);
  });

  it("tells a quick-booking guest the host will call when there is neither a page nor a phone", () => {
    expect(read(quickEmail(bare, 1000))).toContain("เจ้าของที่พักจะติดต่อกลับทางเบอร์โทรที่คุณให้ไว้");
  });

  it("shows the homestay's photo on the confirmation only, and only over https", () => {
    const photo = (url: string) => stay({ homestay: makeHomestay({ hero_image_url: url }) });
    expect(confirmedEmail(photo("https://img.test/a.jpg"))).toContain('src="https://img.test/a.jpg"');
    expect(confirmedEmail(photo("javascript:alert(1)"))).not.toContain("<img");
    expect(cancelledEmail(photo("https://img.test/a.jpg"))).not.toContain("<img");
  });
});

describe("a cart", () => {
  it("counts the houses and shows one pair of dates when they match", () => {
    const text = read(confirmedEmail(stay({ houses: two, total: 4200, discount: 300, paid: 4200 })));
    expect(text).toContain("ยืนยันการจองแล้ว 2 หลัง");
    expect(text).toContain("ยอดก่อนหักส่วนลด ฿4,500 ส่วนลด −฿300 ยอดรวม ฿4,200");
    expect(text.match(/เช็คเอาท์ จ\. 18 ม\.ค\. 2570/g)).toHaveLength(1);
  });

  it("dates each house when they differ, and greets with the earliest arrival", () => {
    const houses = [{ ...house, checkIn: "2027-01-20", checkOut: "2027-01-22" }, house];
    const text = read(confirmedEmail(stay({ houses })));
    expect(text).toContain("วันเสาร์ที่ 16 ม.ค.");
    expect(text).toContain("16 – 18 ม.ค. 2570");
    expect(text).toContain("20 – 22 ม.ค. 2570");
    expect(text).not.toMatch(/เช็คเอาท์ \S+ \d/); // one check-out day would be wrong for a house
    expect(read(cancelledEmail(stay({ houses })))).toContain("20 – 22 ม.ค. 2570");
  });
});

describe("a change the host answered", () => {
  it.each([
    ["dates", { ...same, oldCheckIn: "2027-01-09", oldCheckOut: "2027-01-11" }, "เปลี่ยนวันเข้าพักให้แล้ว", true],
    ["house", { ...same, oldHouse: "บ้านไผ่" }, "เปลี่ยนบ้านพักให้แล้ว", false],
    ["both", { ...same, oldCheckIn: "2027-01-09", oldCheckOut: "2027-01-11", oldHouse: "บ้านไผ่" }, "เปลี่ยนบ้านพักและวันเข้าพักให้แล้ว", true],
  ])("approved %s: says what changed and what it was", (_name, move, title, oldDates) => {
    const text = read(movedEmail(stay(), move));
    expect(text).toContain(title);
    expect(text.includes("วันเดิม")).toBe(oldDates);
    expect(text.includes("เดิม บ้านไผ่")).toBe(!!("oldHouse" in move));
  });

  it("shows the extra payment inside what was paid, and no payment lines when none are known", () => {
    expect(read(movedEmail(stay({ paid: 1400 }), { ...same, extraPaid: 400, oldTotal: 2600 }))).toContain("ชำระแล้ว ฿1,400 รวมที่ชำระเพิ่ม ฿400");
    const unknown = read(movedEmail(stay(), { ...same, hasPayment: false }));
    expect(unknown).not.toContain("ชำระแล้ว");
    expect(unknown).not.toContain("ชำระเมื่อเข้าพัก");
  });

  it("declined: says the booking still stands, and offers another choice of the same kind", () => {
    const dates = notMovedEmail(stay(), { checkIn: "2027-01-23", checkOut: "2027-01-25" }, "เต็ม");
    expect(read(dates)).toContain("การจองเดิมยังอยู่");
    expect(read(dates)).toContain("23 – 25 ม.ค. 2570");
    expect(read(dates)).toContain("เลือกวันอื่น");
    expect(hrefs(dates)[0]).toBe(`${site}/change-booking`);
    expect(read(notMovedEmail(stay(), { checkIn: house.checkIn, checkOut: house.checkOut }))).toContain("เลือกบ้านพักอื่น");
  });
});

describe("text a person typed", () => {
  const X = '<img src=x onerror="alert(1)">';
  const typed = stay({
    name: X,
    location: X,
    hostPhone: X,
    guestName: X,
    code: X,
    homestay: makeHomestay({ location: X, check_in_time: X, check_out_time: X, hero_image_url: `https://x.test/"${X}` }),
    houses: [{ ...house, name: X, guestsLabel: X, options: [{ name: X, price: 100 }] }],
  });
  it.each([
    ["confirmed", confirmedEmail(typed)],
    ["cart", confirmedEmail({ ...typed, houses: [typed.houses[0], typed.houses[0]] })],
    ["checking", checkingEmail(typed)],
    ["quick", quickEmail(typed, 1000)],
    ["cancelled", cancelledEmail(typed, X)],
    ["moved", movedEmail(typed, { ...same, oldHouse: X })],
    ["not moved", notMovedEmail(typed, { checkIn: "2027-01-23", checkOut: "2027-01-25" }, X)],
  ])("%s shows it as text", (_name, html) => {
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain('onerror="');
    expect(html).toContain("&lt;img src=x");
  });
});
