import { ClinicOutcomeSchema, type ClinicOutcome, type ClinicVisit } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import type { useCloseClinicVisit } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { m61ErrorKey, m61FieldPaths, useM61Permission } from "./actionError";
import { M61FormFooter } from "./FormParts";
import { localInputNow, validateCloseVisit } from "./validation";

type CloseField = "leftAt" | "guardianNotifiedAt";
export type CloseVisitMutation = ReturnType<typeof useCloseClinicVisit>;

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
