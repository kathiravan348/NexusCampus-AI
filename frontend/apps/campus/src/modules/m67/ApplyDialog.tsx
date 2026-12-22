import { PlacementApplicationInputSchema, type PlacementDrive } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useApplyToDrive, useUploadPlacementFile } from "@nexus/services";
import { Badge, Button, Field, getDescribedBy, Modal } from "@nexus/ui-core";
import { useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { ActionFooter } from "./ActionFooter";
import { m67ErrorKey, serverFieldPaths, useHasLearnerRole, useM67Permission } from "./actionError";
import { checkPlacementPdf, NATIVE_PDF_INPUT, placementUploadErrorKey } from "./OfferLetterField";

function ApplyForm({
  driveId,
  onClose,
  onSuccess,
}: {
  readonly driveId: string;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const upload = useUploadPlacementFile();
  const apply = useApplyToDrive();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedFileId, setUploadedFileId] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const busy = upload.isPending || apply.isPending;

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0];
    if (!picked) return;
    if (!online) {
      if (inputRef.current) inputRef.current.value = "";
      setSubmitError("m67.action.offline");
      return;
    }
    const invalidKey = checkPlacementPdf(picked);
    if (invalidKey) {
      if (inputRef.current) inputRef.current.value = "";
      setSelectedFile(null);
      setUploadedFileId(null);
      setFieldError(invalidKey);
      setSubmitError(null);
      return;
    }
    setSelectedFile(picked);
    setUploadedFileId(null);
    setFieldError(null);
    setSubmitError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m67.action.offline");
    if (uploadedFileId === null && selectedFile === null) {
      setFieldError("m67.apply.resumeRequired");
      setSubmitError(null);
      return;
    }

    setFieldError(null);
    setSubmitError(null);

    let fileId = uploadedFileId;
    if (fileId === null) {
      try {
        const uploaded = await upload.mutateAsync({
          file: selectedFile!,
          kind: "resume",
          applicationId: null,
        });
        fileId = uploaded.id;
        setUploadedFileId(uploaded.id);
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 422) {
          setFieldError("m67.apply.resumeInvalid");
        } else {
          setSubmitError(placementUploadErrorKey(err));
        }
        return;
      } finally {
        upload.reset();
      }
    }

    const parsed = PlacementApplicationInputSchema.safeParse({ driveId, resumeFileId: fileId });
    if (!parsed.success) {
      setFieldError("m67.apply.resumeInvalid");
      return;
    }

    try {
      await apply.mutateAsync(parsed.data);
      onClose();
      onSuccess("m67.apply.sentNotice");
    } catch (err) {
      const paths = serverFieldPaths(err);
      if (paths.has("resumeFileId")) {
        setUploadedFileId(null);
        setFieldError("m67.apply.resumeInvalid");
        return;
      }
      setSubmitError(paths.has("driveId") ? "m67.apply.notYourProgramme" : m67ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Field
        label={t("m67.apply.resumeLabel")}
        htmlFor={inputId}
        description={t("m67.file.pdfHint")}
        error={fieldError ? t(fieldError) : undefined}
        required
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="application/pdf"
          disabled={!online || busy}
          aria-invalid={fieldError ? true : undefined}
          aria-describedby={getDescribedBy(inputId, true, Boolean(fieldError))}
          className={NATIVE_PDF_INPUT}
          onChange={handleFileChange}
        />
      </Field>
      {!online && <p className="text-body-sm text-text-secondary">{t("m67.action.offline")}</p>}
      {upload.isPending && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m67.file.uploading")}
        </p>
      )}
      {!upload.isPending && (selectedFile !== null || uploadedFileId !== null) && (
        <div>
          <Badge tone="info">
            {t(uploadedFileId !== null ? "m67.file.uploaded" : "m67.file.selected")}
          </Badge>
        </div>
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <ActionFooter
        online={online}
        pending={busy}
        variant="primary"
        submitType="submit"
        confirmLabel="m67.apply.button"
        onCancel={onClose}
      />
    </form>
  );
}

export interface ApplyDialogProps {
  readonly drive: PlacementDrive;
  readonly alreadyApplied: boolean;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only apply dialog on an open drive (D126 / D127). Rendered only for a learner holding
 * `m67.application.submit`, an active learner profile and no `m67.placement.manage` (deny by
 * default), on an open drive the learner has not applied to. Uploads only via
 * `useUploadPlacementFile`; never places a file name, sha256, CTC, learner name or id in a toast,
 * live region, title, URL or log (V-2, V-7).
 */
export function ApplyDialog({ drive, alreadyApplied, onNotice }: ApplyDialogProps) {
  const t = useText();
  const online = useOnline();
  const canSubmit = useM67Permission("m67.application.submit");
  const hasLearner = useHasLearnerRole();
  const canManage = useM67Permission("m67.placement.manage");
  const [open, setOpen] = useState(false);

  if (!canSubmit || !hasLearner || canManage || drive.status !== "open" || alreadyApplied) {
    return null;
  }

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
          {t("m67.apply.button")}
        </Button>
      }
      title={t("m67.apply.title")}
      description={t("m67.apply.description")}
    >
      {open && <ApplyForm driveId={drive.id} onClose={() => setOpen(false)} onSuccess={onNotice} />}
    </Modal>
  );
}
