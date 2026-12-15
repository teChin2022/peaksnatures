import { describe, expect, it } from "vitest";
import {
  AMENITY_PRESETS,
  FALLBACK_ICON,
  ICON_RULES,
  RULE_PRESETS,
  autoIconKey,
  resolveIconKeys,
  withoutLatinGloss,
} from "@/lib/list-icons";
import { LIST_ICONS } from "@/components/booking/list-icon";

it("has a drawable icon for every key it can pick", () => {
  const keys = [
    ...Object.values(FALLBACK_ICON),
    ...ICON_RULES.amenity.map(([, key]) => key),
    ...ICON_RULES.rule.map(([, key]) => key),
  ];
  for (const key of keys) expect(LIST_ICONS).toHaveProperty([key]);
});

describe("autoIconKey", () => {
  it.each(AMENITY_PRESETS)("gives the amenity preset %s its own icon", (label) => {
    expect(autoIconKey(label, "amenity")).not.toBe(FALLBACK_ICON.amenity);
  });

  it.each(RULE_PRESETS)("gives the rule preset %s its own icon", (label) => {
    expect(autoIconKey(label, "rule")).not.toBe(FALLBACK_ICON.rule);
  });

  it("matches Thai and English wording alike", () => {
    expect(autoIconKey("ไวไฟความเร็วสูง", "amenity")).toBe("wifi");
    expect(autoIconKey("Free Wi-Fi", "amenity")).toBe("wifi");
    expect(autoIconKey("หมูกระทะ", "amenity")).toBe("bbq");
    expect(autoIconKey("No smoking indoors", "rule")).toBe("no-smoking");
  });

  it("names the right preset icons", () => {
    expect(autoIconKey("ไวไฟ (WiFi)", "amenity")).toBe("wifi");
    expect(autoIconKey("อาหารเช้า (Breakfast)", "amenity")).toBe("breakfast");
    expect(autoIconKey("ห้ามสูบบุหรี่ (No Smoking)", "rule")).toBe("no-smoking");
    expect(autoIconKey("งดใช้เสียงหลัง 22:00 น. (Quiet hours after 10 pm)", "rule")).toBe("quiet");
  });

  it("does not find a short keyword inside a longer Thai word", () => {
    expect(autoIconKey("ที่ชาร์จโทรศัพท์", "amenity")).toBe("plug"); // ชาร์จ is not ชา (tea)
    expect(autoIconKey("บ้านเรือนไทย", "amenity")).toBe(FALLBACK_ICON.amenity); // เรือน is not เรือ (boat)
    expect(autoIconKey("ใช้พื้นที่ได้อย่างอิสระ", "rule")).toBe(FALLBACK_ICON.rule); // อิสระ is not สระ (pool)
  });

  it("puts the specific phrase ahead of a word it contains", () => {
    expect(autoIconKey("ปิดเครื่องใช้ไฟฟ้าก่อนออกจากบ้าน", "rule")).toBe("plug"); // ไฟฟ้า, not ไฟ (fire)
    expect(autoIconKey("ห้ามก่อไฟ", "rule")).toBe("fire");
    expect(autoIconKey("วิวแม่น้ำ", "amenity")).toBe("river"); // not the generic วิว
  });

  // Critique 2026-12-15 (F16): an unmatched rule showed ⓘ, which reads "note", not "not allowed". Owner: the ban sign
  // for every unmatched rule; a host can still pick another icon.
  it("falls back to each list's default for words it does not know", () => {
    expect(autoIconKey("บ้านไม้ทั้งหลัง", "amenity")).toBe("check");
    expect(autoIconKey("ปฏิบัติตามคำแนะนำของเจ้าของบ้าน", "rule")).toBe("ban");
  });

  // Thai keyboards let น้ำ be typed as น + nikhahit + mai tho + sara aa (นํ้า): it looks the same, but missed every
  // น้ำ keyword, so a host's water heater got the ✓ fallback.
  it("matches น้ำ typed with the split vowel", () => {
    expect(autoIconKey("เครื่องทำน\u0E4D\u0E49\u0E32อุ่น", "amenity")).toBe("hot-water");
    expect(autoIconKey("ห้ามว่ายน\u0E4D\u0E49\u0E32ในลำธาร", "rule")).toBe("pool");
    expect(autoIconKey("ห้ามท\u0E4D\u0E32ลายทรัพย์สิน", "rule")).toBe("damage"); // ทำลาย, sara am split without a tone mark
  });
});

describe("resolveIconKeys", () => {
  it("uses the host's pick where there is one and the auto icon elsewhere", () => {
    expect(
      resolveIconKeys(["ไวไฟ (WiFi)", "ที่จอดรถ (Parking)"], { "ที่จอดรถ (Parking)": "shuttle" }, "amenity"),
    ).toEqual(["wifi", "shuttle"]);
  });

  it("works for a homestay saved before icons existed", () => {
    expect(resolveIconKeys(["ห้ามสูบบุหรี่ (No Smoking)"], undefined, "rule")).toEqual(["no-smoking"]);
  });
});

// The presets carry an English gloss ("ไวไฟ (WiFi)") that wrapped the Thai page's two-column grid to two lines
// (critique 2026-12-15). The Thai page drops it; the stored label, its icon and the English page keep it.
describe("withoutLatinGloss", () => {
  it.each([...AMENITY_PRESETS, ...RULE_PRESETS])("drops the English gloss from the preset %s", (label) => {
    const shown = withoutLatinGloss(label);
    expect(shown).not.toMatch(/[()A-Za-z]/);
    expect(shown).toBe(shown.trim());
  });

  it("keeps the Thai words and anything in them", () => {
    expect(withoutLatinGloss("ไวไฟ (WiFi)")).toBe("ไวไฟ");
    expect(withoutLatinGloss("งดใช้เสียงหลัง 22:00 น. (Quiet hours after 10 pm)")).toBe("งดใช้เสียงหลัง 22:00 น.");
  });

  it("leaves a bracket that is not a trailing English gloss after Thai", () => {
    for (const label of ["ที่จอดรถ (2 คัน)", "WiFi (free)", "Wi-Fi", "ลานกางเต็นท์ (ฟรี)", "ไวไฟ (WiFi) ทั้งที่พัก"]) {
      expect(withoutLatinGloss(label)).toBe(label);
    }
  });
});
