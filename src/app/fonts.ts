import { Anuphan } from "next/font/google";

/** The body font, shared by the root layout and global-error, which replaces that layout when it fails. */
export const anuphan = Anuphan({
  variable: "--font-anuphan",
  subsets: ["thai", "latin"],
});
