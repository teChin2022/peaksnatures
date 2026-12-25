"use client";

import { useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslations } from "next-intl";
import generatePayload from "promptpay-qr";
import { QRCodeCanvas } from "qrcode.react";
import { Check, Copy, Download, ExternalLink } from "lucide-react";
import { saveCanvasImage } from "@/lib/save-image";

/**
 * Opens a banking app from a link. The banks do not publish these addresses: the first three come from 2C2P's payment
 * docs, K PLUS from one developer's note. Try each on a real iPhone and Android phone, and drop one that does not open.
 * Bangkok Bank is left out on purpose: the payment page asks guests not to pay from it (bblSlipNote).
 */
const BANK_APPS = [
  { app: "K PLUS", bank: "phoneBankKbank", href: "kbank.kplus://" },
  { app: "SCB EASY", bank: "phoneBankScb", href: "scbeasy://" },
  { app: "Krungthai NEXT", bank: "phoneBankKtb", href: "ktbnext://" },
  { app: "Krungsri", bank: "phoneBankBay", href: "krungsri-kma://" },
] as const;

const HINT = "text-[13px] leading-relaxed text-pretty text-ink-2";
const RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";

/**
 * The PromptPay code, drawn large with the white border a scanner needs, so the saved picture reads in a banking app.
 * `width` is its size on screen, border included.
 */
export function PromptPayCode({ promptpayId, amount, width, ref }: { promptpayId: string; amount: number; width: number; ref: Ref<HTMLCanvasElement> }) {
  const t = useTranslations("booking");
  return (
    <QRCodeCanvas
      ref={ref}
      value={generatePayload(promptpayId, { amount })}
      size={512}
      marginSize={4}
      level="M"
      aria-label={t("promptpayQr")}
      className="mx-auto block"
      style={{ width, height: width }}
    />
  );
}

export const savePromptPayCode = (canvas: HTMLCanvasElement | null, amount: number) => {
  if (canvas) saveCanvasImage(canvas, `promptpay-${amount}.png`);
};

interface PhonePayStepsProps {
  /** What to transfer now, in baht. */
  amount: number;
  promptpayId: string;
  hostName?: string;
  /** The host's bank account when they show one instead of the QR. */
  bank: { name: string; number: string; holder: string } | null;
  /** What follows the banking app, when it is not "come back and upload the slip". */
  lastSteps?: string[];
  /** Under the last step: the slip upload, where it belongs to the same card. */
  children?: ReactNode;
}

/**
 * Paying on the phone that shows the page (owner-approved mock, 2026-12-25): keep the QR or the account number, open
 * the banking app, come back. A web page can only open the app; the amount travels in the QR or the clipboard.
 */
export function PhonePaySteps({ amount, promptpayId, hostName, bank, lastSteps, children }: PhonePayStepsProps) {
  const t = useTranslations("booking");
  const qrRef = useRef<HTMLCanvasElement>(null);
  const after = lastSteps ?? [t("phoneStepTransfer")];

  return (
    <ol className="space-y-6 [counter-reset:how]">
      {bank ? (
        <Step title={t("phoneStepCopy")}>
          <dl className="divide-y divide-line rounded-xl border border-line bg-white px-4 text-[15px]">
            <Row label={t("bankTransferTitle")} value={bank.name} />
            <Row label={t("bankAccountHolderName")} value={bank.holder} />
            {/* Digits only: a banking app may refuse the dashes, and the amount's comma. */}
            <Row label={t("bankAccountNo")} value={bank.number} copy={bank.number.replace(/\D/g, "")} />
            <Row label={t("phoneAmount")} value={`฿${amount.toLocaleString()}`} copy={String(amount)} />
          </dl>
        </Step>
      ) : (
        <Step title={t("phoneStepSave")}>
          <div className="rounded-xl border border-line bg-white p-4 text-center">
            <span lang="en" className="inline-flex rounded-full bg-[#113566] px-3 py-1 text-[13px] font-semibold text-white">PromptPay</span>
            <PromptPayCode ref={qrRef} promptpayId={promptpayId} amount={amount} width={160} />
            <p className="text-[13px] text-ink-2">
              {hostName && <>{t("promptpayHost", { name: hostName })}<br /></>}
              {t("promptpayId")}: {promptpayId}
            </p>
          </div>
          <button
            type="button"
            onClick={() => savePromptPayCode(qrRef.current, amount)}
            className={`mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full bg-pine px-8 text-[15px] font-semibold text-white transition-colors hover:bg-pine-hover ${RING}`}
          >
            <Download aria-hidden className="size-[18px]" />
            {t("saveQrImage")}
          </button>
          <p className={`mt-2 text-center ${HINT}`}>{t("phoneSaveIphone")}</p>
        </Step>
      )}

      <Step title={t(bank ? "phoneStepPaste" : "phoneStepOpen")}>
        {/* A narrow window on a computer has no banking app to open. */}
        <div className="grid grid-cols-2 gap-2 pointer-fine:hidden">
          {BANK_APPS.map(({ app, bank: bankKey, href }) => (
            <a
              key={app}
              href={href}
              className={`flex min-h-14 items-center justify-between gap-1 rounded-xl border border-line-strong bg-white px-2.5 py-2 transition-colors hover:bg-mist ${RING}`}
            >
              <span className="min-w-0">
                <span lang="en" className="block text-sm leading-snug font-semibold whitespace-nowrap text-ink">{app}</span>{" "}
                <span className="block text-xs leading-snug text-ink-2">{t(bankKey)}</span>
              </span>
              <ExternalLink aria-hidden className="size-4 shrink-0 text-pine" />
            </a>
          ))}
        </div>
        <p className={`mt-2.5 ${HINT}`}>
          {t.rich(bank ? "phoneBankOtherAccount" : "phoneBankOther", { nw: (chunks) => <span className="whitespace-nowrap">{chunks}</span> })}
        </p>
      </Step>

      {after.map((title, i) => (
        <Step key={title} title={title}>{i === after.length - 1 && children}</Step>
      ))}
    </ol>
  );
}

function Step({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <li className="[counter-increment:how]">
      <p className="flex items-start gap-3 text-[15px] font-semibold text-ink before:flex before:size-7 before:shrink-0 before:items-center before:justify-center before:rounded-full before:border-[1.5px] before:border-pine before:text-sm before:font-bold before:text-pine before:lining-nums before:content-[counter(how)]">
        <span className="pt-0.5">{title}</span>
      </p>
      {children && <div className="mt-3">{children}</div>}
    </li>
  );
}

function Row({ label, value, copy }: { label: string; value: string; copy?: string }) {
  return (
    <div className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] content-center gap-x-3 py-2">
      <dt className="text-[13px] text-ink-2">{label}</dt>
      <dd className="col-start-1 font-semibold [overflow-wrap:anywhere] text-ink lining-nums tabular-nums">{value}</dd>
      {copy && <dd className="col-start-2 row-span-2 row-start-1 self-center"><CopyButton label={label} value={copy} /></dd>}
    </div>
  );
}

function CopyButton({ label, value }: { label: string; value: string }) {
  const t = useTranslations("booking");
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      // Back to "Copy": the guest copies the number, then comes back for the amount, and maybe the number again.
      setTimeout(() => setCopied(false), 4000);
    } catch {
      // No clipboard (insecure context, permission): the value is on screen to read.
    }
  };

  const Icon = copied ? Check : Copy;
  return (
    <>
      <button
        type="button"
        onClick={copy}
        aria-label={`${t(copied ? "phoneCopied" : "phoneCopy")} ${label}`}
        className={`flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition-colors ${copied ? "border-transparent bg-pine-mist text-pine-deep" : "border-line-strong bg-white text-ink hover:bg-mist"} ${RING}`}
      >
        <Icon aria-hidden className="size-4" />
        {t(copied ? "phoneCopied" : "phoneCopy")}
      </button>
      <span role="status" className="sr-only">{copied ? `${t("phoneCopied")} ${label}` : ""}</span>
    </>
  );
}
