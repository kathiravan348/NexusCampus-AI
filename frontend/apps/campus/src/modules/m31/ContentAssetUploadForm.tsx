import {
  CONTENT_ASSET_UPLOAD_MAX_BYTES,
  CONTENT_ASSET_UPLOAD_TYPES,
  ContentAssetKindSchema,
  type ContentAssetKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useUploadContentAsset } from "@nexus/services";
import { Button, Field, getDescribedBy, Select } from "@nexus/ui-core";
import { useId, useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";

const DEFAULT_KIND = "image";

function checkFile(file: File, kind: ContentAssetKind): MessageKey | null {
  if (!CONTENT_ASSET_UPLOAD_TYPES[kind].includes(file.type)) return "m31.upload.unsupportedType";
  if (file.size > CONTENT_ASSET_UPLOAD_MAX_BYTES) return "m31.upload.tooLarge";
  if (file.size === 0) return "m31.upload.emptyFile";
  return null;
}

export function ContentAssetUploadForm() {
  const t = useText();
  const online = useOnline();
  const upload = useUploadContentAsset();
  const titleId = useId();
  const fileId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ContentAssetKind>(DEFAULT_KIND);
  const [fileError, setFileError] = useState<MessageKey | null>(null);
  const [failed, setFailed] = useState(false);
  const [uploaded, setUploaded] = useState(false);

  function updateFileFeedback(file: File | undefined, nextKind: ContentAssetKind) {
    setFileError(file ? checkFile(file, nextKind) : null);
    setFailed(false);
    setUploaded(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || upload.isPending) return;
    setUploaded(false);
    setFailed(false);

    const file = fileInput.current?.files?.[0];
    const validationError = file ? checkFile(file, kind) : "common.required";
    setFileError(validationError);
    if (!file || validationError) return;

    try {
      await upload.mutateAsync({ file, kind, fileName: file.name });
      if (fileInput.current) fileInput.current.value = "";
      setKind(DEFAULT_KIND);
      setUploaded(true);
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.status === 422 &&
        error.error.details?.some((detail) => detail.path === "file")
      ) {
        setFileError("m31.upload.fileChanged");
      } else if (
        kind === "image" &&
        !(error instanceof ApiRequestError) &&
        error instanceof Error &&
        /\b(?:JPEG|PNG|WebP)\b/i.test(error.message)
      ) {
        setFileError("m31.upload.imagePreparation");
      } else {
        setFailed(true);
      }
    } finally {
      upload.reset();
    }
  }

  return (
    <form
      aria-labelledby={titleId}
      className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
      onSubmit={(event) => void submit(event)}
      noValidate
    >
      <h2 id={titleId} className="text-section-title font-semibold text-text-primary">
        {t("m31.upload.title")}
      </h2>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m31.upload.offline")}
        </p>
      )}
      {uploaded && (
        <p role="status" className="text-body-sm text-text-primary">
          {t("m31.upload.success")}
        </p>
      )}
      {failed && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t("common.error")}
        </p>
      )}
      <fieldset disabled={!online || upload.isPending} className="min-w-0 space-y-3">
        <Select
          label={t("m31.upload.kind")}
          value={kind}
          options={ContentAssetKindSchema.options.map((value) => ({
            value,
            label: t(`m31.assetKind.${value}`),
          }))}
          onChange={(event) => {
            const nextKind = ContentAssetKindSchema.parse(event.target.value);
            setKind(nextKind);
            updateFileFeedback(fileInput.current?.files?.[0], nextKind);
          }}
        />
        <Field
          label={t("m31.upload.file")}
          htmlFor={fileId}
          error={fileError ? t(fileError) : undefined}
          required
        >
          <input
            ref={fileInput}
            id={fileId}
            type="file"
            accept={CONTENT_ASSET_UPLOAD_TYPES[kind].join(",")}
            required
            aria-invalid={fileError ? true : undefined}
            aria-describedby={getDescribedBy(fileId, false, Boolean(fileError))}
            className="block w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50"
            onChange={(event) => updateFileFeedback(event.target.files?.[0], kind)}
          />
        </Field>
        <Button type="submit" loading={upload.isPending} disabled={!online}>
          {t("m31.upload.submit")}
        </Button>
      </fieldset>
    </form>
  );
}
