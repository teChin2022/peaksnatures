/**
 * Call after a dashboard page writes a price or deposit from the browser:
 * clears the cached pages guests read. Fire-and-forget: if it fails, the
 * caches still expire on their own, only later.
 */
export function refreshGuestPages(): void {
  // keepalive: the host may leave the page right after saving.
  fetch("/api/host/refresh-guest-pages", { method: "POST", keepalive: true }).catch(() => {});
}
