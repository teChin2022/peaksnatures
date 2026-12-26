"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/compress-image";
import {
  ATTACHMENTS_BUCKET,
  ATTACHMENT_SIGNED_URL_TTL_SECONDS,
  MAX_ATTACHMENTS_PER_BOOKING,
  MAX_ATTACHMENT_BYTES,
  mapSignedUrls,
  remainingAttachmentSlots,
  validateAttachmentUpload,
  type AttachmentRejectReason,
} from "@/lib/booking-attachments";
import { FOCUS, RemovePhoto } from "@/components/dashboard/edit-panel";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface AttachmentRow {
  id: string;
  storage_path: string;
  created_at: string;
}

type Attachment = AttachmentRow & { signed_url: string | null };

interface BookingAttachmentsProps {
  bookingId: string;
  /** Named in the heading when the booking holds several houses: images are kept per house. */
  house?: string;
  /** Lets the parent keep its card badge in step without refetching the page. */
  onCountChange?: (bookingId: string, count: number) => void;
}

/**
 * Host-private chat screenshots for one booking.
 *
 * Reads come straight from the browser under the RLS policy in migration 068;
 * writes go through /api/bookings/attachments, which is the only thing allowed
 * to touch the bucket. See that route for why the write is not done here.
 */
export function BookingAttachments({ bookingId, house, onCountChange }: BookingAttachmentsProps) {
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Attachment | null>(null);
  const [deleting, setDeleting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const report = useCallback(
    (rows: Attachment[]) => {
      setAttachments(rows);
      onCountChange?.(bookingId, rows.length);
    },
    [bookingId, onCountChange],
  );

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setLoading(true);
      const supabase = createClient();
      const { data } = await supabase
        .from("booking_attachments")
        .select("id, storage_path, created_at")
        .eq("booking_id", bookingId)
        .order("created_at", { ascending: true });

      const rows = (data as AttachmentRow[] | null) ?? [];
      if (rows.length === 0) {
        if (!cancelled) {
          setAttachments([]);
          setLoading(false);
        }
        return;
      }

      // One batch for the whole grid, the same shape the bookings page uses for
      // slips. mapSignedUrls keeps every row even when the batch comes back
      // short or null, so a signing failure shows placeholders rather than
      // silently dropping images the host knows they uploaded.
      const { data: signed } = await supabase.storage
        .from(ATTACHMENTS_BUCKET)
        .createSignedUrls(
          rows.map((r) => r.storage_path),
          ATTACHMENT_SIGNED_URL_TTL_SECONDS,
        );

      if (cancelled) return;
      setAttachments(mapSignedUrls(rows, signed));
      setLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [bookingId]);

  const rejectMessage = (reason: AttachmentRejectReason | string) => {
    switch (reason) {
      case "LIMIT_REACHED":
        return t("attachmentsLimitReached", { max: MAX_ATTACHMENTS_PER_BOOKING });
      case "FILE_TOO_LARGE":
        return t("attachmentsTooLarge", {
          max: Math.floor(MAX_ATTACHMENT_BYTES / (1024 * 1024)),
        });
      case "INVALID_FILE_TYPE":
        return t("attachmentsInvalidType");
      default:
        return t("attachmentsUploadError");
    }
  };

  const handleSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setUploading(true);
    const added: Attachment[] = [];

    try {
      // Sequential, and sliced to what actually fits — the same shape as the
      // room gallery uploader. remainingAttachmentSlots() is clamped at zero, so
      // a host already at the cap slices nothing rather than slicing from the
      // end of the list.
      const room = remainingAttachmentSlots(attachments.length);
      if (room === 0) {
        toast.error(rejectMessage("LIMIT_REACHED"));
        return;
      }
      const picked = Array.from(files).slice(0, room);
      if (picked.length < files.length) {
        toast.error(rejectMessage("LIMIT_REACHED"));
      }

      for (const [index, file] of picked.entries()) {
        // compressImage throws on an image the browser cannot decode (HEIC with
        // no decoder) and returns the ORIGINAL file when re-encoding would not
        // shrink it. Both are fine — send what we have, exactly as prepareSlip
        // does for payment slips. A compression failure must not cost the host
        // the attachment.
        let prepared = file;
        try {
          prepared = await compressImage(file, { maxDimension: 1920, quality: 0.85 });
        } catch {
          prepared = file;
        }

        // Re-validate after compression: the file may be the untouched original.
        const check = validateAttachmentUpload({
          size: prepared.size,
          type: prepared.type,
          existingCount: attachments.length + added.length,
        });
        if (!check.ok) {
          toast.error(rejectMessage(check.reason));
          continue;
        }

        const form = new FormData();
        form.append("booking_id", bookingId);
        form.append("file", prepared);

        const res = await fetch("/api/bookings/attachments", { method: "POST", body: form });
        const body = await res.json().catch(() => ({}));

        if (!res.ok) {
          toast.error(rejectMessage(body?.reason ?? ""));
          // A rejected file is that file's problem; a full booking or a rate
          // limit ends the batch, since every remaining file would fail too.
          if (body?.reason === "LIMIT_REACHED" || res.status === 429) break;
          continue;
        }

        added.push(body.attachment as Attachment);
        if (index === picked.length - 1) toast.success(t("attachmentsTitle"));
      }
    } finally {
      if (added.length > 0) report([...attachments, ...added]);
      setUploading(false);
      // Without this, re-picking the same file fires no change event.
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleDelete = async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/bookings/attachments/${pendingDelete.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        toast.error(t("attachmentsRemoveError"));
        return;
      }
      report(attachments.filter((a) => a.id !== pendingDelete.id));
      setPendingDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const full = remainingAttachmentSlots(attachments.length) === 0;

  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 text-sm font-semibold break-words text-earth-900">
          {t("attachmentsTitle")}
          {house && ` · ${house}`}
        </h3>
        <button
          type="button"
          disabled={uploading || full}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-1 text-sm font-medium text-brand underline-offset-4 hover:underline disabled:cursor-not-allowed disabled:opacity-50 lg:min-h-10",
            FOCUS,
          )}
        >
          {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
          {t(uploading ? "attachmentsUploading" : "attachmentsAdd")}
        </button>
      </div>

      {/* The privacy promise belongs at the moment of upload — the host is about
          to paste a guest's conversation — not buried in a policy page. */}
      <p className="text-xs text-earth-600 tabular-nums">
        {attachments.length > 0 && `${t("attachmentsCount", { count: attachments.length, max: MAX_ATTACHMENTS_PER_BOOKING })} · `}
        {t("attachmentsPrivateHint")}
      </p>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleSelect}
      />

      {loading ? (
        <Loader2 className="mt-2.5 h-4 w-4 animate-spin text-earth-500" aria-hidden />
      ) : attachments.length > 0 && (
        // Portrait tiles: phone chat screenshots are taller than wide.
        <div className="mt-2.5 grid grid-cols-[repeat(auto-fill,84px)] gap-2">
          {attachments.map((attachment) => (
            <div
              key={attachment.id}
              className="relative aspect-[3/4] overflow-hidden rounded-[10px] border border-earth-200 bg-earth-50"
            >
              {attachment.signed_url ? (
                // rel="noreferrer" is load-bearing, not boilerplate: a signed
                // URL is a credential in a query string and must not travel to
                // the opened page as a Referer header.
                <a
                  href={attachment.signed_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block h-full w-full focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none focus-visible:ring-inset"
                >
                  <Image
                    src={attachment.signed_url}
                    alt={t("attachmentsAlt")}
                    fill
                    sizes="84px"
                    className="object-cover"
                  />
                </a>
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <ImagePlus className="h-5 w-5 text-earth-500" aria-hidden />
                </div>
              )}
              <RemovePhoto label={t("attachmentsRemove")} onClick={() => setPendingDelete(attachment)} />
            </div>
          ))}
        </div>
      )}

      <Dialog open={pendingDelete !== null} onOpenChange={(open) => !open && setPendingDelete(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-red-500" />
              {t("attachmentsRemove")}
            </DialogTitle>
            <DialogDescription className="text-sm text-earth-700">
              {tc("confirmRemoveImage")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setPendingDelete(null)} disabled={deleting}>
              {tc("cancel")}
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {tc("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
