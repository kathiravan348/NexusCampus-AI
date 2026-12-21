import { useText, type MessageKey } from "@nexus/i18n";
import { useUploadWellbeingFile } from "@nexus/services";
import { Badge, Button, Field, getDescribedBy } from "@nexus/ui-core";
import { useId, useRef, useState, type ChangeEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m62FileUploadErrorKey, useM62Permission } from "./actionError";

const ACCEPT = "application/pdf,image/jpeg,image/png";
const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);
const MAX_BYTES = 10 * 1024 * 1024;
const nativeFileInput =
  "block min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50";

function checkPiaFile(file: File): MessageKey | null {
  if (!ALLOWED_TYPES.has(file.type)) return "m61.file.unsupportedType";
  if (file.size === 0) return "m61.file.empty";
  if (file.size > MAX_BYTES) return "m61.file.tooLarge";
  return null;
}

export interface PiaFileFieldProps {
  readonly fileId: string | null;
  readonly onChange: (fileId: string | null) => void;
  readonly required?: boolean;
  readonly error?: MessageKey | undefined;
}

/**
 * Online-only M62 PIA file upload control (D126 / D127 / D225). Rendered only with
 * `m62.safeguarding.manage` (deny by default). Never places file names, sizes, hashes or
 * server text in a toast, live region, title, URL or log (V-2, V-7).
 */
export function PiaFileField({ fileId, onChange, required = false, error }: PiaFileFieldProps) {
  const t = useText();
  const canManage = useM62Permission("m62.safeguarding.manage");
  const online = useOnline();
  const upload = useUploadWellbeingFile();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [localError, setLocalError] = useState<MessageKey | null>(null);

  if (!canManage) return null;

  const displayError = localError ?? error;
  const disabled = !online || upload.isPending;

  async function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!online) {
      setLocalError("m62.action.offline");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    if (upload.isPending) {
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    const invalidKey = checkPiaFile(file);
    if (invalidKey) {
      setLocalError(invalidKey);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setLocalError(null);
    try {
      const uploaded = await upload.mutateAsync(file);
      onChange(uploaded.id);
    } catch (err) {
      setLocalError(m62FileUploadErrorKey(err));
    } finally {
      if (inputRef.current) inputRef.current.value = "";
      upload.reset();
    }
  }

  function handleRemove() {
    setLocalError(null);
    if (inputRef.current) inputRef.current.value = "";
    onChange(null);
  }

  return (
    <div className="space-y-2">
      <Field
        label={t("m62.risk.piaFileLabel")}
        htmlFor={inputId}
        description={t("m61.file.hint")}
        error={displayError ? t(displayError) : undefined}
        required={required}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={ACCEPT}
          disabled={disabled}
          aria-invalid={displayError ? true : undefined}
          aria-describedby={getDescribedBy(inputId, true, Boolean(displayError))}
          className={nativeFileInput}
          onChange={(event) => void handleChange(event)}
        />
      </Field>
      {!online && <p className="text-body-sm text-text-secondary">{t("m62.action.offline")}</p>}
      {upload.isPending && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m61.file.uploading")}
        </p>
      )}
      {!upload.isPending && fileId !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">{t("m62.file.uploaded")}</Badge>
          <Button type="button" variant="secondary" className="min-h-11" onClick={handleRemove}>
            {t("m61.file.remove")}
          </Button>
        </div>
      )}
    </div>
  );
}
