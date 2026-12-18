import { CreditTransferRequestInputSchema } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRequestCreditTransfer, useSubjects, useUploadInternationalFile } from "@nexus/services";
import { Badge, Button, Field, getDescribedBy, Input, Modal, Select } from "@nexus/ui-core";
import { useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m69ErrorKey, serverFieldPaths, useLearnerOptions, useM69Permission } from "./actionError";
import { DialogFooter } from "./DialogFooter";
import {
  checkInternationalFile,
  M69_FILE_ACCEPT,
  M69_FILE_INPUT_CLASS,
  m69FileErrorKey,
} from "./ScanControls";

type TransferField =
  "learnerId" | "externalInstitution" | "externalCourse" | "externalCredits" | "evidenceFileIds";

interface Draft {
  learnerId: string;
  externalInstitution: string;
  externalCourse: string;
  externalCredits: string;
  mappedCourseId: string;
}

const MAX_EVIDENCE = 5;
const EMPTY: Draft = {
  learnerId: "",
  externalInstitution: "",
  externalCourse: "",
  externalCredits: "",
  mappedCourseId: "",
};
const SERVER_FIELD_KEYS: readonly (readonly [TransferField, MessageKey])[] = [
  ["learnerId", "m69.profile.form.learnerRequired"],
  ["externalInstitution", "m69.transfer.form.externalInstitutionRequired"],
  ["externalCourse", "m69.transfer.form.externalCourseRequired"],
  ["externalCredits", "m69.transfer.form.externalCreditsInvalid"],
  ["evidenceFileIds", "m69.transfer.form.evidenceRequired"],
];

function validateDraft(draft: Draft, learnerId: string, evidenceFileIds: readonly string[]) {
  const errors: Partial<Record<TransferField, MessageKey>> = {};
  if (!learnerId) errors.learnerId = "m69.profile.form.learnerRequired";
  const inst = draft.externalInstitution.trim();
  if (!inst || inst.length > 120)
    errors.externalInstitution = "m69.transfer.form.externalInstitutionRequired";
  const course = draft.externalCourse.trim();
  if (!course || course.length > 120)
    errors.externalCourse = "m69.transfer.form.externalCourseRequired";
  const credits = Number(draft.externalCredits.trim() === "" ? "NaN" : draft.externalCredits);
  const badCredits =
    !Number.isFinite(credits) ||
    credits < 0 ||
    credits > 60 ||
    Math.round(credits * 2) !== credits * 2;
  if (badCredits) errors.externalCredits = "m69.transfer.form.externalCreditsInvalid";
  if (evidenceFileIds.length === 0) errors.evidenceFileIds = "m69.transfer.form.evidenceRequired";
  else if (evidenceFileIds.length > MAX_EVIDENCE)
    errors.evidenceFileIds = "m69.transfer.form.evidenceMax";
  return { credits, errors };
}

/**
 * Online-only Record credit transfer request dialog (`m69.international.manage`, deny by default).
 * Uploads evidence files (`transfer_evidence`) before posting; never logs or echoes private text (V-7).
 */
export function TransferRequestDialog({
  onNotice,
}: {
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [open, setOpen] = useState(false);
  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
          {t("m69.transfer.request")}
        </Button>
      }
      title={t("m69.transfer.requestTitle")}
    >
      {open && (
        <TransferRequestForm
          onClose={() => setOpen(false)}
          onSaved={() => (setOpen(false), onNotice("m69.transfer.requestedNotice"))}
        />
      )}
    </Modal>
  );
}

function TransferRequestForm({
  onClose,
  onSaved,
}: {
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const learners = useLearnerOptions();
  const subjects = useSubjects();
  const upload = useUploadInternationalFile();
  const requestTransfer = useRequestCreditTransfer();
  const fileInputId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [evidenceFileIds, setEvidenceFileIds] = useState<readonly string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [fields, setFields] = useState<Partial<Record<TransferField, MessageKey>>>({});
  const [error, setError] = useState<MessageKey | null>(null);

  const selectedLearnerId = draft.learnerId || learners[0]?.value || "";
  const activeLearnerRef = useRef(selectedLearnerId);
  activeLearnerRef.current = selectedLearnerId;
  const courseOptions = [
    { value: "", label: t("m69.profile.form.noneOption") },
    ...(subjects.data?.items ?? []).map((s) => ({ value: s.id, label: s.name })),
  ];
  const busy = uploading || requestTransfer.isPending;

  function handleLearnerChange(nextId: string) {
    setDraft((prev) => ({ ...prev, learnerId: nextId }));
    setEvidenceFileIds([]);
    setFields((prev) => ({ ...prev, learnerId: undefined, evidenceFileIds: undefined }));
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleEvidenceChange(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    if (picked.length === 0) return;
    const fail = (field: TransferField, key: MessageKey) => {
      setFields((prev) => ({ ...prev, [field]: key }));
      if (fileInputRef.current) fileInputRef.current.value = "";
    };
    if (!online) return fail("evidenceFileIds", "m69.action.offline");
    if (!selectedLearnerId) return fail("learnerId", "m69.profile.form.learnerRequired");
    if (evidenceFileIds.length + picked.length > MAX_EVIDENCE)
      return fail("evidenceFileIds", "m69.transfer.form.evidenceMax");
    for (const file of picked) {
      const invalidKey = checkInternationalFile(file);
      if (invalidKey) return fail("evidenceFileIds", invalidKey);
    }
    const chosenLearner = selectedLearnerId;
    setFields((prev) => ({ ...prev, evidenceFileIds: undefined }));
    setError(null);
    setUploading(true);
    try {
      const added: string[] = [];
      for (const file of picked) {
        const res = await upload.mutateAsync({
          file,
          learnerId: chosenLearner,
          purpose: "transfer_evidence",
        });
        added.push(res.id);
      }
      if (activeLearnerRef.current === chosenLearner)
        setEvidenceFileIds((prev) => [...prev, ...added]);
    } catch (err) {
      if (activeLearnerRef.current === chosenLearner)
        setFields((prev) => ({ ...prev, evidenceFileIds: m69FileErrorKey(err, "upload") }));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
      upload.reset();
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const { credits, errors } = validateDraft(draft, selectedLearnerId, evidenceFileIds);
    if (Object.keys(errors).length > 0) return (setFields(errors), setError(null));
    const parsed = CreditTransferRequestInputSchema.safeParse({
      learnerId: selectedLearnerId,
      exchangeEnrolmentId: null,
      externalInstitution: draft.externalInstitution.trim(),
      externalCourse: draft.externalCourse.trim(),
      externalCredits: credits,
      mappedCourseId: draft.mappedCourseId || null,
      evidenceFileIds: [...evidenceFileIds],
    });
    if (!parsed.success) return setError("m69.action.invalid");
    setFields({});
    setError(null);
    try {
      await requestTransfer.mutateAsync(parsed.data);
      onSaved();
    } catch (err) {
      const paths = serverFieldPaths(err);
      const serverErrs: Partial<Record<TransferField, MessageKey>> = {};
      for (const [field, key] of SERVER_FIELD_KEYS) if (paths.has(field)) serverErrs[field] = key;
      setFields(serverErrs);
      setError(m69ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      <Select
        label={t("m69.profile.form.learner")}
        options={learners}
        value={selectedLearnerId}
        error={fields.learnerId ? t(fields.learnerId) : undefined}
        onChange={(e) => handleLearnerChange(e.target.value)}
      />
      <Input
        label={t("m69.transfer.form.externalInstitution")}
        value={draft.externalInstitution}
        error={fields.externalInstitution ? t(fields.externalInstitution) : undefined}
        onChange={(e) => setDraft({ ...draft, externalInstitution: e.target.value })}
      />
      <Input
        label={t("m69.transfer.form.externalCourse")}
        value={draft.externalCourse}
        error={fields.externalCourse ? t(fields.externalCourse) : undefined}
        onChange={(e) => setDraft({ ...draft, externalCourse: e.target.value })}
      />
      <Input
        type="number"
        step={0.5}
        min={0}
        max={60}
        label={t("m69.transfer.form.externalCredits")}
        value={draft.externalCredits}
        error={fields.externalCredits ? t(fields.externalCredits) : undefined}
        onChange={(e) => setDraft({ ...draft, externalCredits: e.target.value })}
      />
      <Select
        label={t("m69.transfer.form.mappedCourse")}
        options={courseOptions}
        value={draft.mappedCourseId}
        onChange={(e) => setDraft({ ...draft, mappedCourseId: e.target.value })}
      />
      <div className="space-y-2">
        <Field
          label={t("m69.transfer.form.evidence")}
          htmlFor={fileInputId}
          description={t("m69.scan.hint")}
          error={fields.evidenceFileIds ? t(fields.evidenceFileIds) : undefined}
          required
        >
          <input
            ref={fileInputRef}
            id={fileInputId}
            type="file"
            multiple
            accept={M69_FILE_ACCEPT}
            disabled={
              !online || busy || !selectedLearnerId || evidenceFileIds.length >= MAX_EVIDENCE
            }
            aria-invalid={fields.evidenceFileIds ? true : undefined}
            aria-describedby={getDescribedBy(fileInputId, true, Boolean(fields.evidenceFileIds))}
            className={M69_FILE_INPUT_CLASS}
            onChange={(event) => void handleEvidenceChange(event)}
          />
        </Field>
        {uploading && (
          <p role="status" className="text-body-sm text-text-secondary">
            {t("m69.transfer.form.evidenceUploading")}
          </p>
        )}
        {evidenceFileIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info">
              {t("m69.transfer.form.evidenceAttached", { count: evidenceFileIds.length })}
            </Badge>
            {evidenceFileIds.map((id, idx) => (
              <Button
                key={id}
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={busy}
                onClick={() => setEvidenceFileIds((prev) => prev.filter((item) => item !== id))}
              >
                {t("m69.transfer.form.removeEvidence", { index: idx + 1 })}
              </Button>
            ))}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
      <DialogFooter
        online={online}
        pending={busy}
        submitKey="m69.transfer.submitRequest"
        onClose={onClose}
      />
    </form>
  );
}
