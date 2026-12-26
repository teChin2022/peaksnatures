const UUID = "[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}";
/** Every folder guests' slips were ever saved in: `bookings/` only in February 2026. */
const ANY_GUEST_SLIP = new RegExp(`^(?:pending|bookings)/${UUID}/slip\\.[^/]+$`);

/**
 * The storage path of a booking's payment slip, from what `payment_slip_url`
 * holds: a plain path ("pending/<id>/slip.jpg") or, on old rows, a full signed
 * URL. Null when there is no slip, or when the value is anything else: it comes
 * from the guest's browser, and the bucket also holds the hosts' billing slips.
 * Import-free, so client and server can share it.
 */
export function slipStoragePath(value: string | null): string | null {
  if (!value) return null;
  let path = value;
  if (value.startsWith("http")) {
    try {
      path = decodeURIComponent(value.match(/\/payment-slips\/([^?]+)/)?.[1] ?? "");
    } catch {
      return null;
    }
  }
  return ANY_GUEST_SLIP.test(path) ? path : null;
}

/** Where /api/verify-slip puts a guest's slip: a folder it names itself, at random. */
const GUEST_SLIP = new RegExp(`^pending/${UUID}/slip\\.[^/]+$`);

/**
 * A slip path as /api/verify-slip gives it out today, or null for anything else.
 * For slips a guest sends with a new booking or a date-change request.
 */
export function guestSlipPath(value: string | null | undefined): string | null {
  return value && GUEST_SLIP.test(value) ? value : null;
}
