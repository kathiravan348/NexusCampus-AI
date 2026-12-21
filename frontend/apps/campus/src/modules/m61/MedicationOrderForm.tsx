import {
  MedicationOrderInputSchema,
  MedicationRouteSchema,
  MedicationScheduleSchema,
  type MedicationOrderInput,
  type MedicationRoute,
  type MedicationSchedule,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddMedicationOrder } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m61ErrorKey, m61FieldPaths, useLearnerPickerData, useM61Permission } from "./actionError";
import { M61FormFooter } from "./FormParts";
import { HealthFileField } from "./HealthFileField";
import { localDateInZone, type ValidationResult } from "./validation";

type OrderField =
  | "learnerId"
  | "name"
  | "dose"
  | "instructions"
  | "startsOn"
  | "endsOn"
  | "storedAt"
  | "consentFileId";

const REQUIRED_FIELDS: readonly OrderField[] = [
  "learnerId",
  "name",
  "dose",
  "instructions",
  "storedAt",
];

function shiftIsoDate(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function validateOrderForm(
  minStart: string,
  v: {
    learnerId: string;
    name: string;
    dose: string;
    route: MedicationRoute;
    schedule: MedicationSchedule;
    instructions: string;
    startsOn: string;
    endsOn: string;
    storedAt: string;
    consentFileId: string | null;
  },
): ValidationResult<MedicationOrderInput, OrderField> {
  const fields: Partial<Record<OrderField, MessageKey>> = {};
  if (!v.learnerId) fields.learnerId = "m61.medication.add.required";
  if (!v.name.trim()) fields.name = "m61.medication.add.required";
  if (!v.dose.trim()) fields.dose = "m61.medication.add.required";
  if (!v.instructions.trim()) fields.instructions = "m61.medication.add.required";
  if (!v.storedAt.trim()) fields.storedAt = "m61.medication.add.required";
  if (!v.startsOn) fields.startsOn = "m61.medication.add.required";
  else if (v.startsOn < minStart) fields.startsOn = "m61.medication.add.datesInvalid";
  if (v.endsOn && v.startsOn && v.endsOn < v.startsOn) {
    fields.endsOn = "m61.medication.add.datesInvalid";
  }
  if (v.consentFileId === null) fields.consentFileId = "m61.medication.add.consentRequired";
  if (Object.keys(fields).length > 0) return { ok: false, fields };
  const parsed = MedicationOrderInputSchema.safeParse({
    learnerId: v.learnerId,
    name: v.name.trim(),
    dose: v.dose.trim(),
    route: v.route,
    schedule: v.schedule,
    instructions: v.instructions.trim(),
    startsOn: v.startsOn,
    endsOn: v.endsOn || null,
    consentFileId: v.consentFileId,
    storedAt: v.storedAt.trim(),
  });
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, fields: {}, form: "m61.action.invalid" };
}

function mapServerOrderErrors(paths: ReadonlySet<string>): Partial<Record<OrderField, MessageKey>> {
  const next: Partial<Record<OrderField, MessageKey>> = {};
  if (paths.has("consentFileId")) next.consentFileId = "m61.medication.add.consentRequired";
  if (paths.has("startsOn")) next.startsOn = "m61.medication.add.datesInvalid";
  if (paths.has("endsOn")) next.endsOn = "m61.medication.add.datesInvalid";
  for (const field of REQUIRED_FIELDS) {
    if (paths.has(field)) next[field] = "m61.medication.add.required";
  }
  return next;
}

function MedicationOrderFields({
  today,
  onClose,
  onNotice,
}: {
  readonly today: string;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { byId: learners } = useLearnerPickerData();
  const add = useAddMedicationOrder();
  const minStart = shiftIsoDate(today, -7);
  const [f, setF] = useState({
    learnerId: "",
    name: "",
    dose: "",
    route: "oral" as MedicationRoute,
    schedule: "daily" as MedicationSchedule,
    instructions: "",
    startsOn: today,
    endsOn: "",
    storedAt: "",
    consentFileId: null as string | null,
  });
  const [errors, setErrors] = useState<Partial<Record<OrderField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);
  const set = <K extends keyof typeof f>(key: K, value: (typeof f)[K]) => {
    setF((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const res = validateOrderForm(minStart, f);
    if (!res.ok) {
      setErrors(res.fields);
      return setSubmitError(res.form ?? null);
    }
    setErrors({});
    setSubmitError(null);
    try {
      await add.mutateAsync(res.data);
      onClose();
      onNotice("m61.medication.add.done");
    } catch (err) {
      const mapped = mapServerOrderErrors(m61FieldPaths(err));
      if (Object.keys(mapped).length > 0) setErrors(mapped);
      else setSubmitError(m61ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <Select
        label={t("m61.allergy.learner")}
        placeholder={t("m61.allergy.learnerPlaceholder")}
        options={learners}
        value={f.learnerId}
        required
        className="min-h-11"
        onChange={(e) => {
          setF((p) => ({ ...p, learnerId: e.target.value, consentFileId: null }));
          setErrors((p) => ({ ...p, learnerId: undefined, consentFileId: undefined }));
        }}
        {...(errors.learnerId ? { error: t(errors.learnerId) } : {})}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label={t("m61.medication.field.name")}
          value={f.name}
          required
          maxLength={120}
          className="min-h-11"
          onChange={(e) => set("name", e.target.value)}
          {...(errors.name ? { error: t(errors.name) } : {})}
        />
        <Input
          label={t("m61.medication.field.dose")}
          value={f.dose}
          required
          maxLength={60}
          className="min-h-11"
          onChange={(e) => set("dose", e.target.value)}
          {...(errors.dose ? { error: t(errors.dose) } : {})}
        />
        <Select
          label={t("m61.medication.field.route")}
          options={MedicationRouteSchema.options.map((v) => ({
            value: v,
            label: t(`m61.medication.route.${camel(v)}`),
          }))}
          value={f.route}
          className="min-h-11"
          onChange={(e) => set("route", e.target.value as MedicationRoute)}
        />
        <Select
          label={t("m61.medication.field.schedule")}
          options={MedicationScheduleSchema.options.map((v) => ({
            value: v,
            label: t(`m61.medication.schedule.${camel(v)}`),
          }))}
          value={f.schedule}
          className="min-h-11"
          onChange={(e) => set("schedule", e.target.value as MedicationSchedule)}
        />
        <Input
          type="date"
          label={t("m61.medication.field.startsOn")}
          value={f.startsOn}
          min={minStart}
          required
          className="min-h-11"
          onChange={(e) => set("startsOn", e.target.value)}
          {...(errors.startsOn ? { error: t(errors.startsOn) } : {})}
        />
        <Input
          type="date"
          label={t("m61.medication.field.endsOn")}
          value={f.endsOn}
          {...(f.startsOn ? { min: f.startsOn } : {})}
          className="min-h-11"
          onChange={(e) => set("endsOn", e.target.value)}
          {...(errors.endsOn ? { error: t(errors.endsOn) } : {})}
        />
      </div>
      <Input
        label={t("m61.medication.field.storedAt")}
        value={f.storedAt}
        required
        maxLength={60}
        className="min-h-11"
        onChange={(e) => set("storedAt", e.target.value)}
        {...(errors.storedAt ? { error: t(errors.storedAt) } : {})}
      />
      <Textarea
        label={t("m61.medication.field.instructions")}
        value={f.instructions}
        required
        maxLength={500}
        onChange={(e) => set("instructions", e.target.value)}
        {...(errors.instructions ? { error: t(errors.instructions) } : {})}
      />
      <fieldset className="space-y-1">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m61.medication.field.consent")}
        </legend>
        <HealthFileField
          learnerId={f.learnerId}
          purpose="medication_consent"
          fileId={f.consentFileId}
          required
          error={errors.consentFileId}
          onChange={(fileId) => set("consentFileId", fileId)}
        />
      </fieldset>
      <M61FormFooter
        pending={add.isPending}
        submitKey="m61.medication.add.open"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to create a medication order with required consent (`m61.health.record`). */
export function MedicationOrderForm({
  onNotice,
}: {
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const canRecord = useM61Permission("m61.health.record");
  const online = useOnline();
  const [open, setOpen] = useState(false);
  if (!canRecord) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="primary" className="min-h-11" disabled={!online}>
            {t("m61.medication.add.open")}
          </Button>
        }
        title={t("m61.medication.add.title")}
      >
        {open && (
          <MedicationOrderFields
            today={localDateInZone(timeZone)}
            onClose={() => setOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m61.action.offline")}</span>
      )}
    </div>
  );
}
