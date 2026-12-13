/** A 10-digit Thai mobile number as 062-206-6259; any other number as the host typed it. */
export function formatThaiPhone(phone: string): string {
  return phone.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");
}
