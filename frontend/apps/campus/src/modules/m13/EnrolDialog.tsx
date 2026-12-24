import { EnrolmentInputSchema, type Learner } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCalendars, useClassGroups, useEnrolLearner } from "@nexus/services";
import { Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { FormAlert, FormFooter, refusedPath } from "../m15/structureForm";

const FORM = "m13-enrol-form";

export interface EnrolValues {
  readonly classGroupId: string;
  readonly rollNumber: string;
  readonly effectiveFrom: string;
}
export type EnrolErrors = Partial<Record<keyof EnrolValues, MessageKey>>;

/** What a refused enrolment says at its field; `capacity` belongs to the class group. */
export function enrolErrors(path: string, conflict: boolean): EnrolErrors | null {
  if (path === "capacity") return { classGroupId: "m13.enrol.full" };
  if (path === "classGroupId") {
    return { classGroupId: conflict ? "m13.enrol.twice" : "m13.enrol.groupInvalid" };
  }
  if (path === "rollNumber") return { rollNumber: "m13.enrol.rollTaken" };
  if (path === "effectiveFrom") return { effectiveFrom: "m13.enrol.dayInvalid" };
  return null;
}

/** Class group, roll number and first day; also used when a learner is added. */
export function EnrolFields({
  institutionId,
  values,
  errors,
  optional = false,
  onChange,
}: {
  readonly institutionId: string;
  readonly values: EnrolValues;
  readonly errors: EnrolErrors;
  /** Offers "no class yet". */
  readonly optional?: boolean;
  readonly onChange: (next: Partial<EnrolValues>) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const groups = useClassGroups();
  const calendars = useCalendars(institutionId);
  const today = todayIn(timeZone);
  // Years that have ended take no new learners.
  const years = new Map(
    (calendars.data?.items ?? [])
      .filter((year) => year.endsOn >= today)
      .map((year) => [year.id, year.academicYear]),
  );
  const options = (groups.data?.items ?? [])
    .filter((row) => row.institutionId === institutionId && years.has(row.academicYearId))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    .map((row) => ({
      value: row.id,
      label: `${row.name} (${row.code}) · ${years.get(row.academicYearId)}`,
    }));
  const none = values.classGroupId === "";
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Select
        label={t("m13.enrol.group")}
        required={!optional}
        placeholder={optional ? undefined : t("common.selectOption")}
        options={optional ? [{ value: "", label: t("m13.enrol.none") }, ...options] : options}
        value={values.classGroupId}
        error={errors.classGroupId && t(errors.classGroupId)}
        onChange={(e) => onChange({ classGroupId: e.target.value })}
      />
      {!(optional && none) && (
        <>
          <Input
            type="date"
            label={t("m13.enrol.from")}
            required
            value={values.effectiveFrom}
            error={errors.effectiveFrom && t(errors.effectiveFrom)}
            onChange={(e) => onChange({ effectiveFrom: e.target.value })}
          />
          <Input
            label={t("m13.enrol.roll")}
            maxLength={20}
            value={values.rollNumber}
            error={errors.rollNumber && t(errors.rollNumber)}
            onChange={(e) => onChange({ rollNumber: e.target.value })}
          />
        </>
      )}
    </div>
  );
}

export const enrolInput = ({ classGroupId, rollNumber, effectiveFrom }: EnrolValues) => ({
  classGroupId,
  rollNumber: rollNumber.trim() || null,
  effectiveFrom,
});

export interface EnrolDialogProps {
  readonly learner: Learner;
  readonly name: string;
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Puts a learner in a class group from a day on (M13, NEX-793). */
export function EnrolDialog({ learner, name, online, onClose }: EnrolDialogProps) {
  const t = useText();
  const toast = useToast();
  const { timeZone } = useRuntime();
  const enrol = useEnrolLearner(learner.id);
  const today = todayIn(timeZone);
  const [values, setValues] = useState<EnrolValues>({
    classGroupId: "",
    rollNumber: "",
    effectiveFrom: today > learner.admissionDate ? today : learner.admissionDate,
  });
  const [errors, setErrors] = useState<EnrolErrors>({});
  const [alert, setAlert] = useState<MessageKey | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    const parsed = EnrolmentInputSchema.safeParse(enrolInput(values));
    if (!parsed.success) {
      setErrors({
        ...(values.classGroupId === "" ? { classGroupId: "common.required" } : {}),
        ...(values.effectiveFrom === "" ? { effectiveFrom: "common.required" } : {}),
      });
      return;
    }
    setErrors({});
    try {
      await enrol.mutateAsync(parsed.data);
      toast.show({ tone: "success", title: t("m13.enrol.done") });
      onClose();
    } catch (error) {
      const refused = refusedPath(error);
      const at = refused && enrolErrors(refused.path, refused.conflict);
      if (at) setErrors(at);
      else setAlert("m13.write.failed");
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("m13.enrol.title", { name })}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={enrol.isPending}
          submitLabel={t("m13.enrol.submit")}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <FormAlert messageKey={alert} />
        <EnrolFields
          institutionId={learner.institutionId}
          values={values}
          errors={errors}
          onChange={(next) => setValues({ ...values, ...next })}
        />
      </form>
    </Modal>
  );
}
