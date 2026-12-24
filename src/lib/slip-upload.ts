/**
 * The page a guest's phone opens from the QR beside the slip upload. The homestay's address (its slug, already public)
 * lets that page show the homestay's name and photo; it is looked up there and never shown as text.
 */
export const slipUploadPath = (sessionId: string, slug: string) => `/upload-slip/${sessionId}?h=${encodeURIComponent(slug)}`;
