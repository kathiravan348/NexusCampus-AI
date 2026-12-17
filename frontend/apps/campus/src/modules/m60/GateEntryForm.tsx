import {
  GateDirectionSchema,
  GateLogEntryInputSchema,
  GateMethodSchema,
  type GateDirection,
  type GateLogEntry,
  type GateMethod,
  type VisitorPass,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import type { useRecordGateEntry } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { m60ErrorKey, serverFieldPaths, useM60Permission } from "./PassesTab";

export type GateRecordMutation = ReturnType<typeof useRecordGateEntry>;

export interface GateOption {
  readonly gateId: string;
  readonly campusId: string;
}

/** D192 rule 1: no learner or staff picker on the gate screen — visitor and vehicle only. */
const ALLOWED_SUBJECTS = ["visitor", "vehicle"] as const;
type AllowedSubject = (typeof ALLOWED_SUBJECTS)[number];

type FieldName = "gateId" | "subjectRefId" | "vehiclePlate";
type FieldErrors = Partial<Record<FieldName, MessageKey>>;

function GateEntryFields({
  gates,
  passes,
  record,
  correctsEntry,
  onClose,
  onNotice,
}: {
  readonly gates: readonly GateOption[];
  readonly passes: readonly VisitorPass[];
  readonly record: GateRecordMutation;
  readonly correctsEntry?: GateLogEntry;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [gateId, setGateId] = useState(correctsEntry?.gateId ?? gates[0]?.gateId ?? "");
  const [direction, setDirection] = useState<GateDirection>(correctsEntry?.direction ?? "in");
  const [subjectKind, setSubjectKind] = useState<AllowedSubject>(
    correctsEntry?.subjectKind === "vehicle" ? "vehicle" : "visitor",
  );
  const [subjectRefId, setSubjectRefId] = useState(
    correctsEntry?.subjectKind === "visitor" ? (correctsEntry.subjectRefId ?? "") : "",
  );
  const [vehiclePlate, setVehiclePlate] = useState(
    correctsEntry?.subjectKind === "vehicle" ? (correctsEntry.vehiclePlate ?? "") : "",
  );
  const [method, setMethod] = useState<GateMethod>(correctsEntry?.method ?? "manual");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const activePasses = passes.filter(
    (pass) => pass.status === "checked_in" || pass.status === "pre_registered",
  );
  const effectiveGate = gates.find((g) => g.gateId === gateId) ?? gates[0];
  const gateOptions = gates.map((g) => ({ value: g.gateId, label: g.gateId }));
  const directionOptions = GateDirectionSchema.options.map((value) => ({
    value,
    label: t(`m60.gate.direction.${value}`),
  }));
  const subjectOptions = ALLOWED_SUBJECTS.map((value) => ({
    value,
    label: t(`m60.gate.subject.${value}`),
  }));
  const passOptions = activePasses.map((pass) => ({ value: pass.id, label: pass.visitorName }));
  const methodOptions = GateMethodSchema.options.map((value) => ({
    value,
    label: t(`m60.gate.method.${value}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors: Partial<Record<FieldName, MessageKey>> = {};
    if (!effectiveGate) errors.gateId = "m60.gate.record.gateRequired";
    if (subjectKind === "visitor" && !subjectRefId) {
      errors.subjectRefId = "m60.gate.record.passRequired";
    }
    const normalizedPlate = vehiclePlate.trim().toUpperCase();
    if (subjectKind === "vehicle" && !normalizedPlate) {
      errors.vehiclePlate = "m60.gate.record.plateInvalid";
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError(null);
      return;
    }

    const parsed = GateLogEntryInputSchema.safeParse({
      campusId: effectiveGate!.campusId,
      gateId: effectiveGate!.gateId,
      at: new Date().toISOString(),
      direction,
      subjectKind,
      subjectRefId: subjectKind === "visitor" ? subjectRefId : null,
      vehiclePlate: subjectKind === "vehicle" ? normalizedPlate : null,
      method,
      correctsEntryId: correctsEntry?.id ?? null,
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      const next: Partial<Record<FieldName, MessageKey>> = {};
      if (paths.has("gateId")) next.gateId = "m60.gate.record.gateRequired";
      if (paths.has("subjectRefId")) next.subjectRefId = "m60.gate.record.passRequired";
      if (paths.has("vehiclePlate")) next.vehiclePlate = "m60.gate.record.plateInvalid";
      setFieldErrors(next);
      setSubmitError(Object.keys(next).length > 0 ? null : "m60.action.invalid");
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    try {
      const result = await record.mutateAsync(parsed.data);
      onClose();
      onNotice(result.queued ? "m60.gate.queued" : "m60.gate.recorded");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: Partial<Record<FieldName, MessageKey>> = {};
      if (paths.has("gateId")) next.gateId = "m60.gate.record.gateRequired";
      if (paths.has("subjectRefId")) next.subjectRefId = "m60.gate.record.passRequired";
      if (paths.has("vehiclePlate")) next.vehiclePlate = "m60.gate.record.plateInvalid";
      if (Object.keys(next).length > 0) {
        setFieldErrors(next);
        setSubmitError(null);
      } else {
        setSubmitError(m60ErrorKey(err, { allowOffline: true }));
      }
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m60.gate.record.gate")}
          options={gateOptions}
          value={effectiveGate?.gateId ?? ""}
          required
          className="min-h-11"
          onChange={(e) => {
            setGateId(e.target.value);
            setFieldErrors((prev) => ({ ...prev, gateId: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.gateId ? { error: t(fieldErrors.gateId) } : {})}
        />
        <Select
          label={t("m60.gate.record.direction")}
          options={directionOptions}
          value={direction}
          className="min-h-11"
          onChange={(e) => setDirection(e.target.value as GateDirection)}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m60.gate.record.subjectKind")}
          options={subjectOptions}
          value={subjectKind}
          className="min-h-11"
          onChange={(e) => {
            setSubjectKind(e.target.value as AllowedSubject);
            setFieldErrors({});
            setSubmitError(null);
          }}
        />
        <Select
          label={t("m60.gate.record.method")}
          options={methodOptions}
          value={method}
          className="min-h-11"
          onChange={(e) => setMethod(e.target.value as GateMethod)}
        />
      </div>
      {subjectKind === "visitor" ? (
        <Select
          label={t("m60.gate.record.pass")}
          placeholder={t("m60.gate.record.passPlaceholder")}
          options={passOptions}
          value={subjectRefId}
          required
          className="min-h-11"
          onChange={(e) => {
            setSubjectRefId(e.target.value);
            setFieldErrors((prev) => ({ ...prev, subjectRefId: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.subjectRefId ? { error: t(fieldErrors.subjectRefId) } : {})}
        />
      ) : (
        <Input
          label={t("m60.gate.record.plate")}
          description={t("m60.gate.record.plateHint")}
          value={vehiclePlate}
          required
          maxLength={15}
          className="min-h-11"
          onChange={(e) => {
            setVehiclePlate(e.target.value.toUpperCase());
            setFieldErrors((prev) => ({ ...prev, vehiclePlate: undefined }));
            setSubmitError(null);
          }}
          {...(fieldErrors.vehiclePlate ? { error: t(fieldErrors.vehiclePlate) } : {})}
        />
      )}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={record.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={record.isPending}>
          {record.isPending ? t("m60.action.saving") : t("m60.gate.record.submit")}
        </Button>
      </div>
    </form>
  );
}

/**
 * L3 offline-capable gate entry and correction modal (`m60.gate.record`).
 * Offers visitor and vehicle only (D192 rule 1: never a learner picker or learner id).
 */
export function GateEntryForm({
  gates,
  passes,
  record,
  correctsEntry,
  onNotice,
}: {
  readonly gates: readonly GateOption[];
  readonly passes: readonly VisitorPass[];
  readonly record: GateRecordMutation;
  readonly correctsEntry?: GateLogEntry;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM60Permission("m60.gate.record");
  const [open, setOpen] = useState(false);

  if (!canRecord) return null;

  const isCorrection = correctsEntry !== undefined;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant={isCorrection ? "secondary" : "primary"}
          className="min-h-11"
          disabled={gates.length === 0}
        >
          {t(isCorrection ? "m60.gate.record.correct" : "m60.gate.record.open")}
        </Button>
      }
      title={t(isCorrection ? "m60.gate.record.correctTitle" : "m60.gate.record.title")}
      description={t(
        isCorrection ? "m60.gate.record.correctDescription" : "m60.gate.record.description",
      )}
    >
      {open && (
        <GateEntryFields
          gates={gates}
          passes={passes}
          record={record}
          {...(correctsEntry ? { correctsEntry } : {})}
          onClose={() => setOpen(false)}
          onNotice={onNotice}
        />
      )}
    </Modal>
  );
}
