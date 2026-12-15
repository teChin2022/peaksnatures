/**
 * Google Maps directions to a homestay (Maps URLs, `dir/?api=1`). The
 * destination is the host's embed's own pin when its URL carries one
 * (`!2d<lng>!3d<lat>`, the map's centre), so the route ends where the map on
 * the page points; otherwise the address text. Null when there is neither.
 * Import-free so the client section and tests can share it.
 */
export function directionsUrl(mapEmbedUrl: string | null, location: string): string | null {
  const pin = mapEmbedUrl?.match(/!2d(-?\d+(?:\.\d+)?)!3d(-?\d+(?:\.\d+)?)/);
  const destination = pin ? `${pin[2]},${pin[1]}` : location.trim();
  return destination ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}` : null;
}

/**
 * True only for Google Maps' own embed links (Share → Embed a map), the one
 * kind Google lets a frame show and the CSP allows (frame-src
 * https://www.google.com/maps/embed). A share or place link left a blank box.
 */
export function isMapEmbedUrl(url: string | null | undefined): boolean {
  return /^https:\/\/www\.google\.com\/maps\/embed(\?|$)/.test(url?.trim() ?? "");
}
