/**
 * Thai has no spaces between words, so a narrow line can break in the middle of one of these. A date ("28 ธ.ค. 2569")
 * and an amount with the words before it stay whole too.
 */
const WHOLE = new RegExp(
  `(${[
    "จากมือถือ",
    "ชำระตอนเช็คอิน",
    "กรุณาตรวจสอบข้อมูล",
    "และลองใหม่อีกครั้ง",
    "คุณสามารถรีวิวได้",
    "ไม่คืนเงินส่วนต่าง ฿[\\d,]+",
    "บ้านพักหรือวันที่",
    "ครอบคลุมการจองใหม่แล้ว",
    "กรุณาเลือกวันอื่น",
    "ยังไม่ได้เช็คอิน",
    "จึงไม่สามารถ",
    "ในวันที่คุณเลือกแล้ว",
    "แล้วกดปุ่มยืนยัน",
    "ลองอีกครั้ง หรือกลับไปหน้าหลัก",
    "\\d{1,2} \\S+ \\d{4}",
  ].join("|")})`,
);

/** The guest pages' copy with the phrases above kept on one line each. */
export function KeepWords({ children }: { children: string }) {
  // split() with one capture group puts the matches at the odd places.
  return children.split(WHOLE).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part));
}
