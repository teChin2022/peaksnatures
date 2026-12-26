/** Who arrives and who leaves today. `today` is the host's local YYYY-MM-DD; the check-ins page also keeps who has already left. */
export function todayWork<T extends { status: string; check_in: string; check_out: string }>(bookings: T[], today: string) {
  return {
    checkins: bookings.filter((b) => b.check_in === today && (b.status === "confirmed" || b.status === "completed")),
    checkouts: bookings.filter((b) => b.check_out === today && b.status === "confirmed"),
  };
}
