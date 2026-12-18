import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { Badge, Button, Field, getDescribedBy } from "@nexus/ui-core";
import { useId, useRef, type ChangeEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m67ErrorKey, useM67Permission } from "./actionError";

const MAX_PDF_BYTES = 5 * 1024 * 1024;

export const NATIVE_PDF_INPUT =
  "block min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50";

/** Validates a placement PDF before any request is sent (PDF only, 1 byte…5 MiB). */
export function checkPlacementPdf(file: File): MessageKey | null {
  if (file.type !== "application/pdf") return "m67.file.unsupportedType";
  if (file.size === 0) return "m67.file.empty";
  if (file.size > MAX_PDF_BYTES) return "m67.file.tooLarge";
  return null;
}

/**
 * Maps an M67 file upload error to a fixed message key (V-7: never echoes file name, sha256,
 * CTC, learner name or id). A 403 from the signed storage endpoint (`code === "internal"`) maps
 * to the expired-link message.
 */
export function placementUploadErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "m67.action.offline";
  }
  if (error instanceof Error && error.message === "Connect to save") {
    return "m67.action.offline";
  }
  if (error instanceof ApiRequestError && error.status === 403 && error.error.code === "internal") {
    return "m67.file.linkExpired";
  }
  return m67ErrorKey(error);
}

export interface OfferLetterFieldProps {
  readonly file: File | null;
  readonly uploadedFileId: string | null;
  readonly pending: boolean;
  readonly error: MessageKey | null;
  readonly onFileSelect: (file: File | null, error: MessageKey | null) => void;
}

/**
 * Online-only M67 offer letter PDF picker for the make-offer form (D126 / D127).
 * Rendered only with `m67.placement.manage` (deny by default). The chosen PDF is uploaded on form
 * submit; never places a file name, sha256, CTC, learner name or id in a toast, live region,
 * title, URL or log (V-2, V-7).
 */
export function OfferLetterField({
  file,
  uploadedFileId,
  pending,
  error,
  onFileSelect,
}: OfferLetterFieldProps) {
  const t = useText();
  const canManage = useM67Permission("m67.placement.manage");
  const online = useOnline();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  if (!canManage) return null;

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    if (!picked) return;
    if (!online) {
      if (inputRef.current) inputRef.current.value = "";
      onFileSelect(null, "m67.action.offline");
      return;
    }
    const invalidKey = checkPlacementPdf(picked);
    if (invalidKey) {
      if (inputRef.current) inputRef.current.value = "";
      onFileSelect(null, invalidKey);
      return;
    }
    onFileSelect(picked, null);
  }

  function handleClear() {
    if (inputRef.current) inputRef.current.value = "";
    onFileSelect(null, null);
  }

  return (
    <div className="space-y-2">
      <Field
        label={t("m67.offer.form.letterLabel")}
        htmlFor={inputId}
        description={t("m67.file.pdfHint")}
        error={error ? t(error) : undefined}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="application/pdf"
          disabled={!online || pending}
          aria-invalid={error ? true : undefined}
          aria-describedby={getDescribedBy(inputId, true, Boolean(error))}
          className={NATIVE_PDF_INPUT}
          onChange={handleChange}
        />
      </Field>
      {!online && <p className="text-body-sm text-text-secondary">{t("m67.action.offline")}</p>}
      {pending && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m67.file.uploading")}
        </p>
      )}
      {!pending && (file !== null || uploadedFileId !== null) && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">
            {t(uploadedFileId !== null ? "m67.file.uploaded" : "m67.file.selected")}
          </Badge>
          <Button type="button" variant="secondary" className="min-h-11" onClick={handleClear}>
            {t("m67.file.clear")}
          </Button>
        </div>
      )}
    </div>
  );
}
