export function fmtTHB(n: number): string {
  return `฿${n.toLocaleString()}`;
}

/** fmtTHB for a figure that can go below zero: "−฿5", where fmtTHB alone prints "฿-5". */
export function fmtNetTHB(n: number): string {
  return n < 0 ? `−${fmtTHB(-n)}` : fmtTHB(n);
}
