export interface PlatformPayment {
  promptpay_id: string | null;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_name: string | null;
  payment_display: string;
}

/** How hosts pay the platform: to its bank account, by PromptPay QR, or neither while it is not set up. */
export function payMethod(payment: PlatformPayment | null): "bank" | "qr" | null {
  if (payment?.payment_display === "bank" && payment.bank_name && payment.bank_account_number) return "bank";
  return payment?.promptpay_id ? "qr" : null;
}
