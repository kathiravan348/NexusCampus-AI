import { PatientKindSchema, type PatientKind } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMe, type useOpenClinicVisit, useSession } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { m61ErrorKey, m61FieldPaths, useCampusOptions, useM61Permission } from "./actionError";
import { M61FormFooter } from "./FormParts";
import { localInputNow, validateOpenVisit } from "./validation";
import { LearnerField, useLearnersReady } from "../../app/PersonField";

type OpenField = "campusId" | "patientRefId" | "arrivedAt" | "complaint";
export type OpenVisitMutation = ReturnType<typeof useOpenClinicVisit>;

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
  const [learnerId, setLearnerId] = useState("");
  const patientOptions = useMemo(() => {
    if (f.patientKind === "staff") {
      const ownName =
        me.data?.person.preferredName ?? me.data?.person.legalName ?? t("m61.patient.staff");
      return (me.data?.roleProfiles ?? [])
        .filter((p) => p.tenantId === tenantId && p.kind === "staff")
        .map((p) => ({ value: p.id, label: ownName }));
    }
    return [];
  }, [f.patientKind, me.data, t, tenantId]);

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
            setLearnerId("");
            clearErr("patientRefId");
          }}
        />
      </div>
      {f.patientKind === "learner" && canReadLearners ? (
        <LearnerField
          label={t("m61.visit.patient")}
          placeholder={t("m61.visit.patientPlaceholder")}
          value={learnerId}
          required
          className="min-h-11"
          onChange={(id, learner) => {
            setLearnerId(id);
            setF((p) => ({ ...p, patientRefId: learner?.roleProfileId ?? "" }));
            clearErr("patientRefId");
          }}
          {...(errors.patientRefId ? { error: t(errors.patientRefId) } : {})}
        />
      ) : (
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
      )}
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
  const canReadLearners = useM61Permission("m13.learner.read");
  useLearnersReady(canRecord && canReadLearners);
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
