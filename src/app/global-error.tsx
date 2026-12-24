"use client";

import { anuphan } from "./fonts";
import "./globals.css";
import { KeepWords } from "@/components/booking/keep-words";
import { GuestErrorView } from "@/components/guest-error-view";

// Replaces the root layout when it fails, so it brings its own <html>, font,
// styles and both languages: no intl provider exists at this level.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="th">
      <body className={`${anuphan.variable} bg-mist antialiased`}>
        <GuestErrorView
          title={<>หน้านี้โหลดไม่สำเร็จ<span lang="en" className="block">This page couldn&apos;t load</span></>}
          description={
            <>
              <KeepWords>เกิดข้อผิดพลาดบางอย่าง ลองอีกครั้ง หรือกลับไปหน้าหลัก</KeepWords>
              <span lang="en" className="mt-1.5 block">Something went wrong. Try again, or go back to the home page.</span>
            </>
          }
          retryLabel={<span>ลองอีกครั้ง · <span lang="en">Try again</span></span>}
          onRetry={reset}
          backHref="/"
          backLabel={<span>กลับหน้าหลัก · <span lang="en">Back to home</span></span>}
        />
      </body>
    </html>
  );
}
