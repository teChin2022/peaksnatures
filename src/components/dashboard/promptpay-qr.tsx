"use client";

import { useRef, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import generatePayload from "promptpay-qr";
import { QRCodeCanvas } from "qrcode.react";
import { Download } from "lucide-react";
import { PILL_BUTTON } from "@/components/dashboard/edit-panel";
import { Button } from "@/components/ui/button";
import { saveCanvasImage } from "@/lib/save-image";
import { cn } from "@/lib/utils";

interface PromptPayQrProps {
  promptpayId: string;
  /** Amount owed — baked into the QR payload and the saved file's name. 0 leaves it for the payer to enter. */
  amount: number;
  /** Who it pays, between the code and its button. */
  children?: ReactNode;
}

/**
 * The platform's PromptPay QR with a "save image" button, so a host paying on
 * the same phone that shows the QR can open the image in their banking app.
 * Shared by SlipPaymentFields, the Billing page and the Wallet top-up.
 */
export function PromptPayQr({ promptpayId, amount, children }: PromptPayQrProps) {
  const t = useTranslations("invoicePay");
  // A canvas, not an SVG: its PNG is ready synchronously, inside the tap that iOS sharing needs.
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const handleSaveQr = () => {
    if (!canvasRef.current) return;
    saveCanvasImage(canvasRef.current, amount > 0 ? `promptpay-${amount}.png` : "promptpay.png");
  };

  return (
    <div className="flex flex-col items-center">
      <div className="rounded-[14px] border border-earth-200 bg-white p-3">
        <QRCodeCanvas ref={canvasRef} value={generatePayload(promptpayId, { amount })} size={168} level="M" role="img" aria-label={t("qrLabel")} />
      </div>
      {children}
      <Button type="button" variant="outline" onClick={handleSaveQr} className={cn(PILL_BUTTON, "mt-3 has-[>svg]:px-[18px] [&_svg]:text-brand")}>
        <Download aria-hidden />
        {t("saveQrImage")}
      </Button>
    </div>
  );
}
