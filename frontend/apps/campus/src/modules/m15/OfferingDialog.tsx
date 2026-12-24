import {
  SubjectOfferingUpdateSchema,
  type AcademicCalendar,
  type ClassGroup,
  type SubjectOffering,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useRemoveSubjectOffering,
  useUpdateSubjectOffering,
} from "@nexus/services";
import { Button, Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { FormAlert, FormFooter, refusedPath } from "./structureForm";
import { useTeacherOptions } from "./teachers";

const FORM = "m15-offering-form";

export interface OfferingDialogProps {
  readonly offering: SubjectOffering;
  readonly group: ClassGroup;
  readonly calendar: AcademicCalendar | undefined;
  /** Subject and class, as the user reads them. */
  readonly name: string;
  readonly online: boolean;
  readonly onClose: () => void;
}

/** Changes the teachers, the part of the year and the periods of one subject of a class (NEX-791). */
export function OfferingDialog({
  offering,
  group,
  calendar,
  name,
  online,
  onClose,
}: OfferingDialogProps) {
  const t = useText();
  const toast = useToast();
  const save = useUpdateSubjectOffering();
  const [periodId, setPeriodId] = useState(offering.periodId ?? "");
  const [weekly, setWeekly] = useState(offering.weeklyPeriods?.toString() ?? "");
  const [staff, setStaff] = useState<readonly string[]>(offering.staffProfileIds);
  const [errors, setErrors] = useState<{ weekly?: MessageKey; period?: MessageKey }>({});
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const current = useTeacherOptions(group.institutionId, group.academicYearId);
  const teachers = [
    ...current,
    ...offering.staffProfileIds
      .filter((id) => !current.some((row) => row.value === id))
      .map((id) => ({ value: id, label: t("m15.offering.formerStaff") })),
  ];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    const parsed = SubjectOfferingUpdateSchema.safeParse({
      periodId: periodId || null,
      staffProfileIds: staff,
      weeklyPeriods: weekly.trim() === "" ? null : Number(weekly),
    });
    if (!parsed.success) {
      setErrors({ weekly: "m15.offering.weeklyInvalid" });
      return;
    }
    setErrors({});
    try {
      await save.mutateAsync({ id: offering.id, input: parsed.data });
      toast.show({ tone: "success", title: t("m15.write.saved") });
      onClose();
    } catch (error) {
      if (refusedPath(error)?.conflict) setErrors({ period: "m15.offering.overlap" });
      else setAlert("m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("m15.write.editNamed", { name })}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={save.isPending}
          submitLabel={t("common.save")}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <FormAlert messageKey={alert} />
        <Select
          label={t("m15.offering.period")}
          options={[
            { value: "", label: t("m15.offering.wholeYear") },
            ...(calendar?.periods ?? []).map((row) => ({ value: row.id, label: row.name })),
          ]}
          value={periodId}
          error={errors.period && t(errors.period)}
          onChange={(e) => setPeriodId(e.target.value)}
        />
        <Input
          type="number"
          numeric
          min={0}
          max={60}
          step={1}
          label={t("m15.offering.weekly")}
          error={errors.weekly && t(errors.weekly)}
          value={weekly}
          onChange={(e) => setWeekly(e.target.value)}
        />
        <fieldset className="space-y-3">
          <legend className="mb-2 text-body-sm font-medium text-text-primary">
            {t("m15.offering.teachers")}
          </legend>
          <p className="text-body-sm text-text-secondary">{t("m15.offering.teachersHint")}</p>
          <div className="max-h-64 space-y-3 overflow-y-auto">
            {teachers.map((row) => (
              <Checkbox
                key={row.value}
                label={row.label}
                checked={staff.includes(row.value)}
                disabled={staff.length >= 10 && !staff.includes(row.value)}
                onCheckedChange={(checked) =>
                  setStaff(
                    checked === true
                      ? [...staff, row.value]
                      : staff.filter((id) => id !== row.value),
                  )
                }
              />
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

/** Asks before a subject is taken from a class; one that is in use stays. */
export function RemoveOfferingDialog({
  offering,
  name,
  online,
  onClose,
}: Pick<OfferingDialogProps, "offering" | "name" | "online" | "onClose">) {
  const t = useText();
  const toast = useToast();
  const remove = useRemoveSubjectOffering();
  const [alert, setAlert] = useState<MessageKey | null>(null);

  async function confirm() {
    setAlert(null);
    try {
      await remove.mutateAsync(offering.id);
      toast.show({ tone: "success", title: t("m15.offering.removed") });
      onClose();
    } catch (error) {
      const used = error instanceof ApiRequestError && error.status === 409;
      setAlert(used ? "m15.offering.inUse" : "m15.write.saveFailed");
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("m15.offering.removeNamed", { name })}
      description={t("m15.offering.removeBody")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={!online}
            loading={remove.isPending}
            onClick={() => void confirm()}
          >
            {t("m15.offering.remove")}
          </Button>
        </>
      }
    >
      <FormAlert messageKey={alert} />
    </Modal>
  );
}
