import {
  MEDIA_UPLOAD_MAX_BYTES,
  MEDIA_UPLOAD_TYPES,
  MediaKindSchema,
  MediaVisibilitySchema,
  type MediaVisibility,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useLearners, useUploadMediaItem } from "@nexus/services";
import { Button, Field, getDescribedBy, Input, Select, Textarea } from "@nexus/ui-core";
import { useId, useRef, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel, usePlanLearnerName } from "../m38/SupportPlanList";

const ACCEPT = Object.values(MEDIA_UPLOAD_TYPES).flat().join(",");
const MAX_TAGS = 30;
const MAX_CAPTION_LENGTH = 500;
const nativeInput =
  "block w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50";

function localNow() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function checkFile(file: File) {
  const kind = MediaKindSchema.options.find((value) =>
    MEDIA_UPLOAD_TYPES[value].includes(file.type),
  );
  if (!kind) return { error: "m91.upload.unsupportedType" } as const;
  if (file.size > MEDIA_UPLOAD_MAX_BYTES) return { error: "m91.upload.tooLarge" } as const;
  if (file.size === 0) return { error: "m91.upload.emptyFile" } as const;
  return { kind } as const;
}

export function MediaUploadForm() {
  const t = useText();
  const online = useOnline();
  const learners = useLearners();
  const learnerName = usePlanLearnerName();
  const upload = useUploadMediaItem();
  const titleId = useId();
  const fileId = useId();
  const learnersId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<MessageKey | null>(null);
  const [tagError, setTagError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const [uploaded, setUploaded] = useState(false);
  const [capturedAt, setCapturedAt] = useState(localNow);
  const [visibility, setVisibility] = useState<MediaVisibility>("staff_only");
  const [caption, setCaption] = useState("");
  const [taggedLearnerIds, setTaggedLearnerIds] = useState<string[]>([]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || upload.isPending) return;
    setUploaded(false);
    setSubmitError(null);
    setFileError(null);
    setTagError(null);

    const file = fileInput.current?.files?.[0];
    if (!file) {
      setFileError("common.required");
      return;
    }
    const checked = checkFile(file);
    if (checked.error) {
      setFileError(checked.error);
      return;
    }
    const { kind } = checked;
    if (taggedLearnerIds.length > MAX_TAGS) {
      setTagError("m91.upload.tooManyTags");
      return;
    }
    if (visibility !== "staff_only" && taggedLearnerIds.length === 0) {
      setTagError("m91.upload.tagRequired");
      return;
    }
    const takenAt = new Date(capturedAt);
    if (!Number.isFinite(takenAt.getTime())) {
      setSubmitError("m91.upload.invalidDate");
      return;
    }

    try {
      await upload.mutateAsync({
        file,
        kind,
        fileName: file.name,
        capturedAt: takenAt.toISOString(),
        visibility,
        caption: caption.trim() || null,
        taggedLearnerIds,
        outcomeIds: [],
      });
      if (fileInput.current) fileInput.current.value = "";
      setCapturedAt(localNow());
      setVisibility("staff_only");
      setCaption("");
      setTaggedLearnerIds([]);
      setUploaded(true);
    } catch (error) {
      if (
        error instanceof ApiRequestError &&
        error.status === 422 &&
        error.error.details?.some((detail) => detail.path === "file")
      ) {
        setFileError("m91.upload.fileChanged");
      } else if (
        kind === "photo" &&
        !(error instanceof ApiRequestError) &&
        error instanceof Error &&
        /\b(?:JPEG|PNG|WebP)\b/i.test(error.message)
      ) {
        setFileError("m91.upload.photoPreparation");
      } else {
        setSubmitError("common.error");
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
        {t("m91.upload.title")}
      </h2>
      {!online && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m91.upload.offline")}
        </p>
      )}
      {uploaded && (
        <p role="status" className="text-body-sm text-text-primary">
          {t("m91.upload.success")}
        </p>
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <fieldset disabled={!online || upload.isPending} className="min-w-0 space-y-3">
        <Field
          label={t("m91.upload.file")}
          htmlFor={fileId}
          description={t("m91.upload.fileHint")}
          error={fileError ? t(fileError) : undefined}
          required
        >
          <input
            ref={fileInput}
            id={fileId}
            type="file"
            accept={ACCEPT}
            required
            aria-invalid={fileError ? true : undefined}
            aria-describedby={getDescribedBy(fileId, true, Boolean(fileError))}
            className={nativeInput}
            onChange={(event) => {
              const file = event.target.files?.[0];
              setFileError(file ? (checkFile(file).error ?? null) : null);
              setSubmitError(null);
              setUploaded(false);
            }}
          />
        </Field>
        <Input
          label={t("m91.upload.takenAt")}
          type="datetime-local"
          required
          value={capturedAt}
          onChange={(event) => setCapturedAt(event.target.value)}
        />
        <Select
          label={t("m91.upload.visibility")}
          options={MediaVisibilitySchema.options.map((value) => ({
            value,
            label: t(`m91.visibility.${camel(value)}`),
          }))}
          value={visibility}
          onChange={(event) => {
            setVisibility(MediaVisibilitySchema.parse(event.target.value));
            setTagError(null);
          }}
        />
        <Textarea
          label={t("m91.upload.caption")}
          maxLength={MAX_CAPTION_LENGTH}
          value={caption}
          onChange={(event) => setCaption(event.target.value)}
        />
        <Field
          label={t("m91.upload.learners")}
          htmlFor={learnersId}
          description={t("m91.upload.learnerHint")}
          error={tagError ? t(tagError) : undefined}
          required={visibility !== "staff_only"}
        >
          <select
            id={learnersId}
            multiple
            required={visibility !== "staff_only"}
            value={taggedLearnerIds}
            aria-invalid={tagError ? true : undefined}
            aria-describedby={getDescribedBy(learnersId, true, Boolean(tagError))}
            className={nativeInput}
            onChange={(event) => {
              setTaggedLearnerIds(
                Array.from(event.target.selectedOptions, (option) => option.value),
              );
              setTagError(null);
            }}
          >
            {learners.data?.items.map((learner, index) => (
              <option key={learner.id} value={learner.id}>
                {t("m91.upload.learnerOption", {
                  name: learnerName(learner.id, index),
                  number: learner.learnerNumber,
                })}
              </option>
            ))}
          </select>
        </Field>
        {learners.isPending && <p role="status">{t("common.loading")}</p>}
        {learners.isError && !learners.data && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t("m91.upload.learnersUnavailable")}
          </p>
        )}
        <Button type="submit" loading={upload.isPending} disabled={!online}>
          {t("m91.upload.submit")}
        </Button>
      </fieldset>
    </form>
  );
}
