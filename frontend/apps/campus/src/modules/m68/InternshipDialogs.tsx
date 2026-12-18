import {
  InternshipInputSchema,
  InternshipKindSchema,
  InternshipPatchSchema,
  type Internship,
  type InternshipKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddInternship, useUpdateInternship } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import {
  INTERNSHIP_FIELD_ERRORS,
  m68ErrorKey,
  serverFieldPaths,
  useM68LearnerOptions,
  useM68MentorOptions,
  useM68Permission,
  validateInternshipForm,
  type InternshipFieldKey,
  type InternshipFormValues,
} from "./actionError";
import { DialogFooter, FormStatus } from "./InternshipStatusActions";
import { INTERNSHIP_INPUT_FIELDS } from "./internshipFields";

function InternshipForm({
  internship,
  internships,
  onClose,
  onNotice,
}: {
  readonly internship?: Internship;
  readonly internships: readonly Internship[];
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const learnerOptions = useM68LearnerOptions();
  const mentorOptions = useM68MentorOptions(internships);
  const addInternship = useAddInternship();
  const updateInternship = useUpdateInternship();

  const [v, setV] = useState<InternshipFormValues>(() => ({
    learnerId: internship?.learnerId ?? "",
    mentorId: internship?.mentorStaffProfileId ?? "",
    kind: internship?.kind ?? "internship",
    hostName: internship?.hostName ?? "",
    role: internship?.role ?? "",
    supervisorName: internship?.supervisorName ?? "",
    supervisorEmail: internship?.supervisorEmail ?? "",
    startsOn: internship?.startsOn ?? "",
    endsOn: internship?.endsOn ?? "",
    requiredHours: String(internship?.requiredHours ?? 240),
    credits: internship?.credits != null ? String(internship.credits) : "",
    stipend: internship?.stipendMonthly != null ? (internship.stipendMonthly / 100).toFixed(2) : "",
    currency: internship?.currency ?? "",
  }));
  const [errors, setErrors] = useState<Partial<Record<InternshipFieldKey, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveLearner = v.learnerId || learnerOptions[0]?.value || "";
  const effectiveMentor = v.mentorId || mentorOptions[0]?.value || "";
  const busy = addInternship.isPending || updateInternship.isPending;

  const set = <K extends keyof InternshipFormValues>(
    key: K,
    val: InternshipFormValues[K],
    ...clearKeys: InternshipFieldKey[]
  ) => {
    setV((prev) => ({ ...prev, [key]: val }));
    if (clearKeys.length > 0) {
      setErrors((prev) => {
        const copy = { ...prev };
        for (const ck of clearKeys) copy[ck] = undefined;
        return copy;
      });
    }
    setSubmitError(null);
  };

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m68.action.offline");
    const vals = { ...v, learnerId: effectiveLearner, mentorId: effectiveMentor };
    const { next, hrs, credNum, stipendMonthly, currency } = validateInternshipForm(
      vals,
      !!internship,
    );
    if (Object.keys(next).length > 0) return (setErrors(next), setSubmitError(null));

    const common = {
      kind: v.kind,
      hostName: v.hostName.trim(),
      recruiterId: internship?.recruiterId ?? null,
      role: v.role.trim(),
      supervisorName: v.supervisorName.trim(),
      supervisorEmail: v.supervisorEmail.trim(),
      mentorStaffProfileId: effectiveMentor,
      startsOn: v.startsOn,
      endsOn: v.endsOn,
      requiredHours: hrs,
      credits: credNum,
      stipendMonthly,
      currency,
    };
    const schema = internship ? InternshipPatchSchema : InternshipInputSchema;
    const payload = internship ? common : { ...common, learnerId: effectiveLearner };
    if (!schema.safeParse(payload).success) return setSubmitError("m68.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      if (internship) {
        await updateInternship.mutateAsync({ internshipId: internship.id, input: common });
        onClose();
        onNotice("m68.internship.updated");
      } else {
        await addInternship.mutateAsync({ ...common, learnerId: effectiveLearner });
        onClose();
        onNotice("m68.internship.added");
      }
    } catch (err) {
      const mapped: Partial<Record<InternshipFieldKey, MessageKey>> = {};
      for (const p of serverFieldPaths(err)) {
        if (p in INTERNSHIP_FIELD_ERRORS) {
          mapped[p as InternshipFieldKey] = INTERNSHIP_FIELD_ERRORS[p as InternshipFieldKey];
        }
      }
      if (Object.keys(mapped).length > 0) setErrors(mapped);
      else setSubmitError(m68ErrorKey(err));
    }
  }

  const err = (k: InternshipFieldKey) => (errors[k] ? t(errors[k]) : undefined);
  const kindOptions = InternshipKindSchema.options.map((value) => ({
    value,
    label: t(`m68.internship.kind.${camel(value)}`),
  }));

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {!internship && (
        <Select
          label={t("m68.internship.field.learner")}
          options={learnerOptions}
          value={effectiveLearner}
          error={err("learnerId")}
          className="min-h-11"
          onChange={(e) => set("learnerId", e.target.value, "learnerId")}
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label={t("m68.internship.field.mentor")}
          options={mentorOptions}
          value={effectiveMentor}
          error={err("mentorStaffProfileId")}
          className="min-h-11"
          onChange={(e) => set("mentorId", e.target.value, "mentorStaffProfileId")}
        />
        <Select
          label={t("m68.internship.field.kind")}
          options={kindOptions}
          value={v.kind}
          className="min-h-11"
          onChange={(e) => set("kind", e.target.value as InternshipKind)}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {INTERNSHIP_INPUT_FIELDS.map((f) => (
          <Input
            key={f.key}
            label={t(f.label)}
            type={f.type}
            value={v[f.key]}
            required={f.required}
            step={f.step}
            min={f.min}
            max={f.max}
            maxLength={f.maxLength}
            error={err(f.errorKey)}
            onChange={(e) =>
              set(
                f.key,
                e.target.value,
                ...(f.extraClear ? [f.errorKey, f.extraClear] : [f.errorKey]),
              )
            }
          />
        ))}
      </div>
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={busy}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={busy ? t("m68.action.saving") : t("m68.internship.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/** Add or edit an internship (`m68.internship.manage`, online only). */
export function InternshipDialog({
  internship,
  internships,
  onNotice,
}: {
  readonly internship?: Internship;
  readonly internships: readonly Internship[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM68Permission("m68.internship.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;
  if (internship && internship.status !== "planned" && internship.status !== "active") return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={internship ? "secondary" : "primary"}
          size="sm"
          className="min-h-11"
          disabled={!online}
        >
          {t(internship ? "m68.internship.edit" : "m68.internship.add")}
        </Button>
      }
      title={t(internship ? "m68.internship.editTitle" : "m68.internship.addTitle")}
      description={t(
        internship ? "m68.internship.editDescription" : "m68.internship.addDescription",
      )}
    >
      {open && (
        <InternshipForm
          internship={internship}
          internships={internships}
          onClose={() => setOpen(false)}
          onNotice={onNotice}
        />
      )}
    </Modal>
  );
}
