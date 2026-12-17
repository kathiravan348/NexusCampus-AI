import {
  ClinicOutcomeSchema,
  PatientKindSchema,
  type ClinicOutcome,
  type ClinicVisit,
  type PatientKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useMe,
  useSession,
  type useCloseClinicVisit,
  type useOpenClinicVisit,
} from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import {
  localInputNow,
  m61ErrorKey,
  m61FieldPaths,
  useCampusOptions,
  useLearnerPickerData,
  useM61Permission,
  validateCloseVisit,
  validateOpenVisit,
} from "./actionError";
import { M61FormFooter } from "./DoseForm";

type OpenField = "campusId" | "patientRefId" | "arrivedAt" | "complaint";
type CloseField = "leftAt" | "guardianNotifiedAt";
export type OpenVisitMutation = ReturnType<typeof useOpenClinicVisit>;
export type CloseVisitMutation = ReturnType<typeof useCloseClinicVisit>;

function OpenVisitFields({
  openVisit,
  onClose,
  onNotice,
}: {
  readonly openVisit: OpenVisitMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const me = useMe();
  const tenantId = useSession().session?.tenantId;
  const { firstId, options: campusOptions } = useCampusOptions();
  const { byProfile } = useLearnerPickerData();
  const canReadLearners = useM61Permission("m13.learner.read");
  const [f, setF] = useState({
    campusId: firstId,
    patientKind: "learner" as PatientKind,
    patientRefId: "",
    arrivedAt: localInputNow(),
    complaint: "",
  });
  const [errors, setErrors] = useState<Partial<Record<OpenField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = f.campusId || firstId;
  const patientOptions = useMemo(() => {
    if (f.patientKind === "staff") {
      const ownName =
        me.data?.person.preferredName ?? me.data?.person.legalName ?? t("m61.patient.staff");
      return (me.data?.roleProfiles ?? [])
        .filter((p) => p.tenantId === tenantId && p.kind === "staff")
        .map((p) => ({ value: p.id, label: ownName }));
    }
    return canReadLearners ? byProfile : [];
  }, [byProfile, canReadLearners, f.patientKind, me.data, t, tenantId]);

  const clearErr = (k: OpenField) => setErrors((p) => ({ ...p, [k]: undefined }));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const res = validateOpenVisit({ ...f, campusId: effectiveCampusId });
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      const result = await openVisit.mutateAsync(res.data);
      onClose();
      onNotice(result.queued ? "m61.offline.queued" : "m61.visit.opened");
    } catch (err) {
      const paths = m61FieldPaths(err);
      const srv: Partial<Record<OpenField, MessageKey>> = {};
      if (paths.has("campusId")) srv.campusId = "m61.visit.campusRequired";
      if (paths.has("patientRefId")) srv.patientRefId = "m61.visit.patientRequired";
      if (paths.has("arrivedAt")) srv.arrivedAt = "m61.visit.arrivedAtInvalid";
      if (paths.has("complaint")) srv.complaint = "m61.visit.complaintRequired";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m61ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m61.visit.campus")}
          options={campusOptions}
          value={effectiveCampusId}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, campusId: e.target.value }));
            clearErr("campusId");
          }}
          {...(errors.campusId ? { error: t(errors.campusId) } : {})}
        />
        <Select
          label={t("m61.visit.patientKind")}
          options={PatientKindSchema.options.map((v) => ({
            value: v,
            label: t(`m61.patient.${v}`),
          }))}
          value={f.patientKind}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, patientKind: e.target.value as PatientKind, patientRefId: "" }));
            clearErr("patientRefId");
          }}
        />
      </div>
      <Select
        label={t("m61.visit.patient")}
        placeholder={t("m61.visit.patientPlaceholder")}
        options={patientOptions}
        value={f.patientRefId}
        required
        className="min-h-11"
        onChange={(e) => {
          setF((p) => ({ ...p, patientRefId: e.target.value }));
          clearErr("patientRefId");
        }}
        {...(errors.patientRefId ? { error: t(errors.patientRefId) } : {})}
      />
      <Input
        type="datetime-local"
        label={t("m61.visit.arrivedAtLabel")}
        value={f.arrivedAt}
        required
        className="min-h-11"
        onChange={(e) => {
          setF((p) => ({ ...p, arrivedAt: e.target.value }));
          clearErr("arrivedAt");
        }}
        {...(errors.arrivedAt ? { error: t(errors.arrivedAt) } : {})}
      />
      <Textarea
        label={t("m61.visit.complaint")}
        value={f.complaint}
        required
        maxLength={300}
        onChange={(e) => {
          setF((p) => ({ ...p, complaint: e.target.value }));
          clearErr("complaint");
        }}
        {...(errors.complaint ? { error: t(errors.complaint) } : {})}
      />
      <M61FormFooter
        pending={openVisit.isPending}
        submitKey="m61.visit.openAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** L2 offline-capable modal to open a clinic visit (`m61.health.record`). */
export function OpenVisitModal({
  openVisit,
  onNotice,
}: {
  readonly openVisit: OpenVisitMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM61Permission("m61.health.record");
  const [open, setOpen] = useState(false);
  if (!canRecord) return null;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="primary" className="min-h-11">
          {t("m61.visit.openAction")}
        </Button>
      }
      title={t("m61.visit.openTitle")}
      description={t("m61.visit.openDescription")}
    >
      {open && (
        <OpenVisitFields openVisit={openVisit} onClose={() => setOpen(false)} onNotice={onNotice} />
      )}
    </Modal>
  );
}

function CloseVisitFields({
  visit,
  closeVisit,
  onClose,
  onNotice,
}: {
  readonly visit: ClinicVisit;
  readonly closeVisit: CloseVisitMutation;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [f, setF] = useState({
    leftAt: localInputNow(),
    outcome: "returned_to_class" as ClinicOutcome,
    assessment: "",
    guardianNotifiedAt: "",
  });
  const [errors, setErrors] = useState<Partial<Record<CloseField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const needsNotice =
    visit.patientKind === "learner" && (f.outcome === "sent_home" || f.outcome === "hospital");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const res = validateCloseVisit(visit, f);
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      const result = await closeVisit.mutateAsync({ visitId: visit.id, input: res.data });
      onClose();
      onNotice(result.queued ? "m61.offline.queued" : "m61.visit.closed");
    } catch (err) {
      const paths = m61FieldPaths(err);
      const srv: Partial<Record<CloseField, MessageKey>> = {};
      if (paths.has("leftAt")) srv.leftAt = "m61.visit.leftAtInvalid";
      if (paths.has("guardianNotifiedAt"))
        srv.guardianNotifiedAt = "m61.visit.guardianNoticeRequired";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m61ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          type="datetime-local"
          label={t("m61.visit.leftAtLabel")}
          value={f.leftAt}
          required
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, leftAt: e.target.value }));
            setErrors((p) => ({ ...p, leftAt: undefined }));
          }}
          {...(errors.leftAt ? { error: t(errors.leftAt) } : {})}
        />
        <Select
          label={t("m61.visit.outcomeLabel")}
          options={ClinicOutcomeSchema.options.map((v) => ({
            value: v,
            label: t(`m61.visit.outcome.${camel(v)}`),
          }))}
          value={f.outcome}
          className="min-h-11"
          onChange={(e) => {
            setF((p) => ({ ...p, outcome: e.target.value as ClinicOutcome }));
            setErrors((p) => ({ ...p, guardianNotifiedAt: undefined }));
          }}
        />
      </div>
      <Input
        type="datetime-local"
        label={t("m61.visit.guardianNotifiedLabel")}
        value={f.guardianNotifiedAt}
        required={needsNotice}
        className="min-h-11"
        onChange={(e) => {
          setF((p) => ({ ...p, guardianNotifiedAt: e.target.value }));
          setErrors((p) => ({ ...p, guardianNotifiedAt: undefined }));
        }}
        {...(errors.guardianNotifiedAt ? { error: t(errors.guardianNotifiedAt) } : {})}
      />
      <Textarea
        label={t("m61.visit.assessmentLabel")}
        value={f.assessment}
        maxLength={2000}
        onChange={(e) => setF((p) => ({ ...p, assessment: e.target.value }))}
      />
      <M61FormFooter
        pending={closeVisit.isPending}
        submitKey="m61.visit.closeAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** L2 offline-capable modal to close an open clinic visit (`m61.health.record`). */
export function CloseVisitModal({
  visit,
  closeVisit,
  onNotice,
}: {
  readonly visit: ClinicVisit;
  readonly closeVisit: CloseVisitMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM61Permission("m61.health.record");
  const [open, setOpen] = useState(false);
  if (!canRecord || visit.leftAt !== null) return null;
  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button variant="secondary" className="min-h-11">
          {t("m61.visit.closeAction")}
        </Button>
      }
      title={t("m61.visit.closeTitle")}
      description={t("m61.visit.closeDescription")}
    >
      {open && (
        <CloseVisitFields
          visit={visit}
          closeVisit={closeVisit}
          onClose={() => setOpen(false)}
          onNotice={onNotice}
        />
      )}
    </Modal>
  );
}
