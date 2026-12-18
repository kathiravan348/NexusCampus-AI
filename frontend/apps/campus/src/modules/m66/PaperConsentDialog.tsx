import {
  ConsentDecisionSchema,
  TripConsentInputSchema,
  type ConsentDecision,
  type Trip,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useGuardianRelationships,
  useLearners,
  usePeople,
  useRecordTripConsent,
  useUploadTripConsentFile,
} from "@nexus/services";
import { Badge, Checkbox, Field, getDescribedBy, Select } from "@nexus/ui-core";
import { useId, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey, serverFieldPaths, useM66Permission } from "./actionError";
import { ActionModal, isFamilyTrip, LearnerSelectField } from "./ConsentPaymentDialogs";
import { RiskFooter as Footer } from "./RiskDialogs";

const ACCEPT = "application/pdf,image/jpeg,image/png";
const ALLOWED_TYPES: ReadonlySet<string> = new Set(["application/pdf", "image/jpeg", "image/png"]);
const MAX_BYTES = 10 * 1024 * 1024;
const nativeFileInput =
  "block min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-bg-surface p-2 text-body-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-50";

type PaperField = "learnerId" | "guardianPersonId" | "paperFileId";
type UploadedScan = {
  readonly fileId: string;
  readonly tripId: string;
  readonly learnerId: string;
};

function checkScanFile(file: File): MessageKey | null {
  if (!ALLOWED_TYPES.has(file.type)) return "m66.consent.paper.unsupportedType";
  if (file.size === 0) return "m66.consent.paper.fileEmpty";
  if (file.size > MAX_BYTES) return "m66.consent.paper.fileTooLarge";
  return null;
}

function uploadErrorKey(error: unknown): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "m66.action.offline";
  if (error instanceof Error && error.message === "Connect to save") return "m66.action.offline";
  if (
    error instanceof ApiRequestError &&
    error.status === 403 &&
    error.error.code !== "forbidden"
  ) {
    return "m66.consent.paper.linkExpired";
  }
  return m66ErrorKey(error);
}

function PaperConsentForm({
  trip,
  onClose,
  onSuccess,
}: {
  readonly trip: Trip;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const learners = useLearners();
  const people = usePeople();
  const uploadFile = useUploadTripConsentFile();
  const recordConsent = useRecordTripConsent();
  const fileInputId = useId();

  const [learnerId, setLearnerId] = useState("");
  const [guardianPersonId, setGuardianPersonId] = useState("");
  const [decision, setDecision] = useState<ConsentDecision>("given");
  const [medicalNoteShared, setMedicalNoteShared] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedScan, setUploadedScan] = useState<UploadedScan | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<PaperField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effLearnerId = trip.learnerIds.includes(learnerId) ? learnerId : (trip.learnerIds[0] ?? "");
  const selectedLearner = (learners.data?.items ?? []).find((l) => l.id === effLearnerId) ?? null;
  const relationships = useGuardianRelationships(selectedLearner?.personId ?? null);

  const personNames = useMemo(
    () => new Map((people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName])),
    [people.data],
  );
  const guardianOptions = useMemo(() => {
    const seen = new Set<string>();
    return (relationships.data?.items ?? []).flatMap((rel) => {
      if (seen.has(rel.guardianPersonId)) return [];
      seen.add(rel.guardianPersonId);
      return [
        {
          value: rel.guardianPersonId,
          label: personNames.get(rel.guardianPersonId) ?? t("m66.consent.paper.guardian"),
        },
      ];
    });
  }, [relationships.data, personNames, t]);

  const effGuardianId = guardianOptions.some((o) => o.value === guardianPersonId)
    ? guardianPersonId
    : (guardianOptions[0]?.value ?? "");
  const reusableFileId =
    uploadedScan?.tripId === trip.id && uploadedScan.learnerId === effLearnerId
      ? uploadedScan.fileId
      : null;
  const noGuardian =
    selectedLearner !== null &&
    !relationships.isPending &&
    !relationships.isError &&
    !effGuardianId;
  const guardianError =
    fieldErrors.guardianPersonId ?? (noGuardian ? "m66.consent.paper.noGuardian" : undefined);
  const busy = uploadFile.isPending || recordConsent.isPending;

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    setUploadedScan(null);
    setSubmitError(null);
    const invalidKey = file ? checkScanFile(file) : null;
    setSelectedFile(invalidKey ? null : file);
    setFieldErrors((prev) => ({ ...prev, paperFileId: invalidKey ?? undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m66.action.offline");
    if (busy) return;

    const errors: Partial<Record<PaperField, MessageKey>> = {};
    if (!effLearnerId) errors.learnerId = "m66.action.invalid";
    if (!effGuardianId) errors.guardianPersonId = "m66.consent.paper.noGuardian";
    if (reusableFileId === null) {
      if (!selectedFile) {
        errors.paperFileId = fieldErrors.paperFileId ?? "m66.consent.paper.fileRequired";
      } else {
        const invalidKey = checkScanFile(selectedFile);
        if (invalidKey) errors.paperFileId = invalidKey;
      }
    }
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    setFieldErrors({});
    setSubmitError(null);

    let paperFileId = reusableFileId;
    if (paperFileId === null) {
      try {
        const uploaded = await uploadFile.mutateAsync({
          file: selectedFile!,
          tripId: trip.id,
          learnerId: effLearnerId,
        });
        paperFileId = uploaded.id;
        setUploadedScan({ fileId: uploaded.id, tripId: trip.id, learnerId: effLearnerId });
      } catch (err) {
        if (err instanceof ApiRequestError && err.status === 422) {
          setFieldErrors({ paperFileId: "m66.consent.paper.fileInvalid" });
        } else {
          setSubmitError(uploadErrorKey(err));
        }
        return;
      } finally {
        uploadFile.reset();
      }
    }

    const parsed = TripConsentInputSchema.safeParse({
      tripId: trip.id,
      learnerId: effLearnerId,
      guardianPersonId: effGuardianId,
      decision,
      medicalNoteShared,
      signatureMethod: "paper_scan",
      paperFileId,
    });
    if (!parsed.success) return setSubmitError("m66.action.invalid");

    try {
      await recordConsent.mutateAsync(parsed.data);
      onClose();
      onSuccess("m66.consent.paper.recorded");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: Partial<Record<PaperField, MessageKey>> = {};
      if (paths.has("paperFileId")) next.paperFileId = "m66.consent.paper.fileInvalid";
      if (paths.has("guardianPersonId"))
        next.guardianPersonId = "m66.consent.paper.guardianInvalid";
      if (paths.has("learnerId")) next.learnerId = "m66.action.invalid";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m66ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <LearnerSelectField
        learnerIds={trip.learnerIds}
        value={effLearnerId}
        onChange={(nextId) => {
          setLearnerId(nextId);
          setGuardianPersonId("");
          setUploadedScan(null);
          setSubmitError(null);
          setFieldErrors((prev) => ({
            ...prev,
            learnerId: undefined,
            guardianPersonId: undefined,
          }));
        }}
      />
      {fieldErrors.learnerId && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(fieldErrors.learnerId)}
        </p>
      )}
      <Select
        label={t("m66.consent.paper.guardian")}
        options={guardianOptions}
        value={effGuardianId}
        required
        className="min-h-11"
        disabled={busy || guardianOptions.length === 0}
        onChange={(e) => {
          setGuardianPersonId(e.target.value);
          setFieldErrors((prev) => ({ ...prev, guardianPersonId: undefined }));
        }}
        {...(guardianOptions.length === 0
          ? { placeholder: t("m66.consent.paper.noGuardian") }
          : {})}
        {...(guardianError ? { error: t(guardianError) } : {})}
      />
      <Select
        label={t("m66.consent.form.decision")}
        options={ConsentDecisionSchema.options.map((v) => ({
          value: v,
          label: t(`m66.consent.decision.${camel(v)}`),
        }))}
        value={decision}
        className="min-h-11"
        disabled={busy}
        onChange={(e) => setDecision(e.target.value as ConsentDecision)}
      />
      <div className="flex min-h-11 items-center">
        <Checkbox
          label={t("m66.consent.paper.medicalNoteShared")}
          checked={medicalNoteShared}
          disabled={busy}
          onCheckedChange={(checked) => setMedicalNoteShared(checked === true)}
        />
      </div>
      <div className="space-y-2">
        <Field
          label={t("m66.consent.paper.scanLabel")}
          htmlFor={fileInputId}
          description={t("m66.consent.paper.scanHint")}
          error={fieldErrors.paperFileId ? t(fieldErrors.paperFileId) : undefined}
          required
        >
          <input
            id={fileInputId}
            type="file"
            accept={ACCEPT}
            disabled={!online || busy}
            aria-invalid={fieldErrors.paperFileId ? true : undefined}
            aria-describedby={getDescribedBy(fileInputId, true, Boolean(fieldErrors.paperFileId))}
            className={nativeFileInput}
            onChange={handleFileChange}
          />
        </Field>
        {uploadFile.isPending && (
          <p role="status" className="text-body-sm text-text-secondary">
            {t("m66.consent.paper.uploading")}
          </p>
        )}
        {!uploadFile.isPending && reusableFileId !== null && (
          <Badge tone="info">{t("m66.consent.paper.uploaded")}</Badge>
        )}
      </div>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <Footer
        online={online}
        pending={busy}
        submitKey="m66.consent.paper.submit"
        onClose={onClose}
      />
    </form>
  );
}

/**
 * Online-only M66 paper-scan consent dialog (`m66.trips.manage`, deny by default; D126 / D127).
 * Rendered for a trip in `open_for_consent` or `confirmed` state; never leaks file name, sha256,
 * learner/guardian names, medical notes or ids into toasts, live regions, titles, URLs or logs (V-2, V-7).
 */
export function PaperConsentDialog({
  trip,
  onNotice,
}: {
  readonly trip?: Trip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const canManage = useM66Permission("m66.trips.manage");
  if (!canManage || !trip || !isFamilyTrip(trip)) return null;
  return (
    <ActionModal labelKey="m66.consent.paper.record" titleKey="m66.consent.paper.recordTitle">
      {(close) => <PaperConsentForm trip={trip} onClose={close} onSuccess={onNotice} />}
    </ActionModal>
  );
}
