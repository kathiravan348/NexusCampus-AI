import {
  EmploymentTypeSchema,
  StaffRecordInputSchema,
  StaffRecordUpdateSchema,
  type EmploymentType,
  type Position,
  type StaffEmployment,
  type StaffMember,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateStaffRecord, useTenant, useUpdateStaffRecord } from "@nexus/services";
import { Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";
import { camel } from "../m38/SupportPlanList";
import { m47ErrorKey } from "./actionError";

const FORM = "m47-record-form";

/** The fields as typed; `""` = nothing chosen. */
interface Draft {
  readonly staffProfileId: string;
  readonly status: "onboarding" | "active";
  readonly campusId: string;
  readonly positionId: string;
  readonly employeeNumber: string;
  readonly employmentType: EmploymentType;
  readonly startDate: string;
  readonly endDate: string;
  readonly probationEndsOn: string;
  readonly lineManagerStaffProfileId: string;
}
type Field = keyof Draft;

const INVALID: Readonly<Partial<Record<Field, MessageKey>>> = {
  employeeNumber: "m47.record.numberInvalid",
  endDate: "m47.employment.endDateBeforeStart",
  probationEndsOn: "m47.record.probationInvalid",
  lineManagerStaffProfileId: "m47.record.managerInvalid",
};
const CONFLICT: Readonly<Partial<Record<Field, MessageKey>>> = {
  staffProfileId: "m47.record.personTaken",
  employeeNumber: "m47.record.numberTaken",
  positionId: "m47.record.positionFull",
};

export interface StaffRecordDialogProps {
  /** `null` adds a record. */
  readonly record: StaffEmployment | null;
  readonly members: readonly StaffMember[];
  /** Staff who have no record yet. */
  readonly candidates: readonly StaffMember[];
  readonly positions: readonly Position[];
  readonly onClose: () => void;
  readonly onSaved: () => void;
}

/** Creates or changes the employment record of a staff member (NEX-790, L1). */
export function StaffRecordDialog({
  record,
  members,
  candidates,
  positions,
  onClose,
  onSaved,
}: StaffRecordDialogProps) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const create = useCreateStaffRecord();
  const update = useUpdateStaffRecord();
  const own = members.find((row) => row.staffProfileId === record?.staffProfileId);
  const [draft, setDraft] = useState<Draft>({
    staffProfileId: record?.staffProfileId ?? "",
    status: "active",
    campusId: own?.campusId ?? "",
    positionId: record?.positionId ?? "",
    employeeNumber: record?.employeeNumber ?? "",
    employmentType: record?.employmentType ?? "permanent",
    startDate: record?.startDate ?? "",
    endDate: record?.endDate ?? "",
    probationEndsOn: record?.probationEndsOn ?? "",
    lineManagerStaffProfileId: record?.lineManagerStaffProfileId ?? "",
  });
  const [errors, setErrors] = useState<Partial<Record<Field, MessageKey>>>({});
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const person = members.find((row) => row.staffProfileId === draft.staffProfileId);
  const errorOf = (field: Field) => (errors[field] ? t(errors[field]) : undefined);
  const change = (next: Partial<Draft>) => {
    setDraft({ ...draft, ...next });
    setErrors(
      Object.fromEntries(
        Object.entries(errors).filter(([field]) => !(field in next)),
      ) as typeof errors,
    );
  };
  const text = (field: Field) => ({
    value: draft[field],
    error: errorOf(field),
    onChange: (e: { target: { value: string } }) => change({ [field]: e.target.value }),
  });

  const none = { value: "", label: t("m47.record.none") };
  const positionOptions = positions
    .filter(
      (row) =>
        row.id === record?.positionId ||
        (row.status === "open" && row.institutionId === person?.institutionId),
    )
    .map((row) => ({ value: row.id, label: `${row.title} (${row.code})` }));
  const managerOptions = members
    .filter((row) => row.staffProfileId !== draft.staffProfileId && row.status === "active")
    .map((row) => ({ value: row.staffProfileId, label: row.name }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    const { staffProfileId, status, campusId, ...typed } = draft;
    const fields = {
      ...typed,
      employeeNumber: typed.employeeNumber.trim().toUpperCase(),
      positionId: typed.positionId || null,
      endDate: typed.endDate || null,
      probationEndsOn: typed.probationEndsOn || null,
      lineManagerStaffProfileId: typed.lineManagerStaffProfileId || null,
    };
    const parsed = record
      ? StaffRecordUpdateSchema.safeParse({ ...fields, campusId: campusId || null })
      : StaffRecordInputSchema.safeParse({ ...fields, staffProfileId, status });
    if (!parsed.success) {
      const found: Partial<Record<Field, MessageKey>> = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0] as Field;
        found[field] ??=
          draft[field] === "" ? "common.required" : (INVALID[field] ?? "m47.action.invalid");
      }
      setErrors(found);
      return;
    }
    try {
      if ("staffProfileId" in parsed.data) await create.mutateAsync(parsed.data);
      else if (record) await update.mutateAsync({ id: record.id, input: parsed.data });
      onSaved();
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      const field = refused?.path as Field | undefined;
      const key = field && (refused?.conflict ? CONFLICT : INVALID)[field];
      if (field && key) setErrors({ [field]: key });
      else setAlert(m47ErrorKey(error, "m47.employment.conflict"));
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={record ? t("m47.record.edit", { name: own?.name ?? "" }) : t("m47.record.add")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={create.isPending || update.isPending}
          disabled={!record && candidates.length === 0}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <FormAlert messageKey={alert} />
        {!record && candidates.length === 0 && (
          <p className="text-body-sm text-text-secondary">{t("m47.record.nobody")}</p>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!record && (
            <>
              <Select
                label={t("m47.record.person")}
                description={t("m47.record.personHint")}
                required
                placeholder={t("m47.record.pick")}
                options={candidates.map((row) => ({ value: row.staffProfileId, label: row.name }))}
                value={draft.staffProfileId}
                error={errorOf("staffProfileId")}
                onChange={(e) => change({ staffProfileId: e.target.value, positionId: "" })}
              />
              <Select
                label={t("m47.record.status")}
                required
                options={(["active", "onboarding"] as const).map((value) => ({
                  value,
                  label: t(`m47.employmentStatus.${value}`),
                }))}
                value={draft.status}
                onChange={(e) => change({ status: e.target.value as Draft["status"] })}
              />
            </>
          )}
          <Input
            label={t("m47.record.number")}
            description={t("m47.record.numberHint")}
            required
            {...text("employeeNumber")}
          />
          <Select
            label={t("m47.record.type")}
            required
            options={EmploymentTypeSchema.options.map((value) => ({
              value,
              label: t(`m47.employmentType.${camel(value)}`),
            }))}
            {...text("employmentType")}
          />
          <Select
            label={t("m47.record.position")}
            options={[none, ...positionOptions]}
            {...text("positionId")}
          />
          <Select
            label={t("m47.record.manager")}
            options={[none, ...managerOptions]}
            {...text("lineManagerStaffProfileId")}
          />
          {record && (
            <Select
              label={t("m47.record.campus")}
              options={[
                { value: "", label: t("m47.record.allCampuses") },
                ...(tenant.data?.campuses ?? [])
                  .filter((row) => row.institutionId === own?.institutionId)
                  .map((row) => ({ value: row.id, label: row.name })),
              ]}
              {...text("campusId")}
            />
          )}
          <Input type="date" label={t("m47.record.start")} required {...text("startDate")} />
          <Input
            type="date"
            label={t("m47.record.probation")}
            min={draft.startDate}
            {...text("probationEndsOn")}
          />
          <Input
            type="date"
            label={t("m47.record.end")}
            description={t("m47.record.endHint")}
            min={draft.startDate}
            {...text("endDate")}
          />
        </div>
      </form>
    </Modal>
  );
}
