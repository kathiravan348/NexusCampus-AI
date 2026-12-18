import {
  InternationalProfilePatchSchema,
  VisaRecordPatchSchema,
  type InternationalProfile,
  type VisaRecord,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useInternationalFileLink,
  useUpdateInternationalProfile,
  useUpdateVisaRecord,
  useUploadInternationalFile,
} from "@nexus/services";
import { Button, Field, getDescribedBy } from "@nexus/ui-core";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m69ErrorKey, useM69Permission } from "./actionError";

export const M69_FILE_ACCEPT = "application/pdf,image/jpeg,image/png";
const ALLOWED_TYPES: ReadonlySet<string> = new Set(["application/pdf", "image/jpeg", "image/png"]);
const MAX_BYTES = 10 * 1024 * 1024;
export const M69_FILE_INPUT_CLASS =
  "block min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50";

/** Client-side check matching NEX-598 (PDF / JPEG / PNG, 1 byte to 10 MiB). */
export function checkInternationalFile(file: File): MessageKey | null {
  if (!ALLOWED_TYPES.has(file.type)) return "m69.scan.unsupportedType";
  if (file.size === 0) return "m69.scan.empty";
  if (file.size > MAX_BYTES) return "m69.scan.tooLarge";
  return null;
}

/**
 * Maps an M69 file upload or open error to a fixed message key.
 * 403 on an expired signed upload form or open link maps to "Link expired — try again".
 * Never echoes file names, sha256, passport/visa references, or server messages (V-7).
 */
export function m69FileErrorKey(error: unknown, mode: "upload" | "open"): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "m69.action.offline";
  if (error instanceof ApiRequestError) {
    if (error.status === 403) {
      if (mode === "open" || error.error.code === "internal") return "m69.scan.linkExpired";
      return "m69.action.forbidden";
    }
    if (mode === "upload" && error.status === 422) return "m69.scan.checkFailed";
  }
  if (error instanceof Error && error.message === "Connect to save") return "m69.action.offline";
  return m69ErrorKey(error);
}

export type ScanControlsProps =
  | {
      readonly kind: "passport";
      readonly profile: InternationalProfile;
      readonly onNotice: (key: MessageKey) => void;
    }
  | {
      readonly kind: "visa";
      readonly visa: VisaRecord;
      readonly onNotice: (key: MessageKey) => void;
    };

/**
 * Online-only passport / visa scan upload and open controls (`m69.international.manage`, deny by
 * default, D126 / D127 / D205). Signed links are used immediately in a new tab and never stored in
 * state, query cache, the DOM or logs.
 */
export function ScanControls(props: ScanControlsProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const upload = useUploadInternationalFile();
  const getLink = useInternationalFileLink();
  const updateProfile = useUpdateInternationalProfile();
  const updateVisa = useUpdateVisaRecord();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [openingIndex, setOpeningIndex] = useState<number | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage) return null;

  const isPassport = props.kind === "passport";
  const fileIds = isPassport ? props.profile.passportFileIds : props.visa.fileIds;
  const maxFiles = isPassport ? 3 : 5;
  const atLimit = fileIds.length >= maxFiles;
  const busy = uploading || openingIndex !== null;

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!online) {
      setError("m69.action.offline");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (atLimit) {
      setError("m69.scan.limitReached");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    const invalidKey = checkInternationalFile(file);
    if (invalidKey) {
      setError(invalidKey);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const learnerId = isPassport ? props.profile.learnerId : props.visa.learnerId;
      const uploaded = await upload.mutateAsync({
        file,
        learnerId,
        purpose: isPassport ? "passport" : "visa",
      });
      if (isPassport) {
        const parsed = InternationalProfilePatchSchema.safeParse({
          passportFileIds: [...props.profile.passportFileIds, uploaded.id],
        });
        if (!parsed.success) {
          setError("m69.action.invalid");
          return;
        }
        await updateProfile.mutateAsync({ profileId: props.profile.id, input: parsed.data });
        props.onNotice("m69.scan.passportSaved");
      } else {
        const parsed = VisaRecordPatchSchema.safeParse({
          fileIds: [...props.visa.fileIds, uploaded.id],
        });
        if (!parsed.success) {
          setError("m69.action.invalid");
          return;
        }
        await updateVisa.mutateAsync({ visaId: props.visa.id, input: parsed.data });
        props.onNotice("m69.scan.visaSaved");
      }
    } catch (err) {
      setError(m69FileErrorKey(err, "upload"));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
      upload.reset();
    }
  }

  async function handleOpen(fileId: string, index: number) {
    if (!online) {
      setError("m69.action.offline");
      return;
    }
    setError(null);
    setOpeningIndex(index);
    try {
      const link = await getLink.mutateAsync(fileId);
      window.open(link.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(m69FileErrorKey(err, "open"));
    } finally {
      setOpeningIndex(null);
      getLink.reset();
    }
  }

  return (
    <div className="w-full space-y-2 border-t border-border-default pt-2">
      {isPassport && (
        <p className="text-body-sm text-text-secondary">
          {t("m69.scan.passportCount", { count: fileIds.length })}
        </p>
      )}
      {fileIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {fileIds.map((fileId, idx) => (
            <Button
              key={fileId}
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={!online || busy}
              onClick={() => void handleOpen(fileId, idx)}
            >
              {fileIds.length === 1
                ? t("m69.scan.open")
                : t("m69.scan.openNumber", { index: idx + 1 })}
            </Button>
          ))}
        </div>
      )}
      <Field
        label={t(isPassport ? "m69.scan.uploadPassport" : "m69.scan.uploadVisa")}
        htmlFor={inputId}
        description={t(atLimit ? "m69.scan.limitReached" : "m69.scan.hint")}
        error={error ? t(error) : undefined}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={M69_FILE_ACCEPT}
          disabled={!online || busy || atLimit}
          aria-invalid={error ? true : undefined}
          aria-describedby={getDescribedBy(inputId, true, Boolean(error))}
          className={M69_FILE_INPUT_CLASS}
          onChange={(event) => void handleFileChange(event)}
        />
      </Field>
      {uploading && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m69.scan.uploading")}
        </p>
      )}
      {openingIndex !== null && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m69.scan.opening")}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
    </div>
  );
}
