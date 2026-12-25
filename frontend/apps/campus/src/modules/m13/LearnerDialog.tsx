import {
  LearnerInputSchema,
  LearnerUpdateSchema,
  type Learner,
  type LearnerMatches,
  type Person,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCreateLearner, useDuplicateCheck, useTenant, useUpdateLearner } from "@nexus/services";
import { Checkbox, Input, Modal, Select, useToast } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import {
  FormAlert,
  FormFooter,
  fieldKey,
  institutionOptions,
  refusedPath,
} from "../m15/structureForm";
import { EnrolFields, enrolErrors, enrolInput, type EnrolErrors } from "./EnrolDialog";

const FORM = "m13-learner-form";
/** What a field says when it is filled in wrongly. */
const INVALID = {
  legalName: "m13.write.nameInvalid",
  preferredName: "m13.write.nameInvalid",
  dateOfBirth: "m13.write.bornInvalid",
  email: "m13.write.emailInvalid",
  phone: "m13.write.phoneInvalid",
  learnerNumber: "m13.write.numberInvalid",
  admissionDate: "m13.write.admissionInvalid",
  campusId: "m13.write.campusInvalid",
} as const satisfies Record<string, MessageKey>;
type Field = keyof typeof INVALID;
type Errors = Partial<Record<Field, MessageKey>>;
const isField = (name: string): name is Field => name in INVALID;

export interface LearnerDialogProps {
  /** The learner and person to change; without them the dialog adds a learner. */
  readonly learner?: Learner;
  readonly person?: Person;
  /** Birth date, email and phone are hidden from this viewer: they are not shown and not sent. */
  readonly hidesContact?: boolean;
  readonly online: boolean;
  readonly onClose: () => void;
  readonly onSaved?: (learnerId: string) => void;
}

/** Adds a learner, with a look for duplicates, or changes one (M13, NEX-793). */
export function LearnerDialog({
  learner,
  person,
  hidesContact = false,
  online,
  onClose,
  onSaved,
}: LearnerDialogProps) {
  const t = useText();
  const toast = useToast();
  const { timeZone } = useRuntime();
  const today = todayIn(timeZone);
  const tenant = useTenant();
  const create = useCreateLearner();
  const update = useUpdateLearner(learner?.id ?? "");
  const check = useDuplicateCheck();
  const institutions = tenant.data?.institutions ?? [];

  const [chosen, setChosen] = useState("");
  const institutionId = learner?.institutionId ?? (chosen || (institutions[0]?.id ?? ""));
  const [values, setValues] = useState<Record<Field, string>>({
    legalName: person?.legalName ?? "",
    preferredName: person?.preferredName ?? "",
    dateOfBirth: person?.dateOfBirth ?? "",
    email: person?.email ?? "",
    phone: person?.phone ?? "",
    learnerNumber: learner?.learnerNumber ?? "",
    admissionDate: learner?.admissionDate ?? today,
    campusId: learner?.campusId ?? "",
  });
  const [enrolment, setEnrolment] = useState({
    classGroupId: "",
    rollNumber: "",
    effectiveFrom: today,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [groupErrors, setGroupErrors] = useState<EnrolErrors>({});
  const [matches, setMatches] = useState<LearnerMatches["matches"]>([]);
  const [isAnother, setIsAnother] = useState(false);
  const [alert, setAlert] = useState<MessageKey | null>(null);

  const change = (field: Field) => (event: { target: { value: string } }) => {
    setValues({ ...values, [field]: event.target.value });
    if (field === "legalName" || field === "dateOfBirth") {
      setMatches([]);
      setIsAnother(false);
    }
  };
  const text = (field: Field) => ({
    value: values[field],
    error: errors[field] && t(errors[field]),
    onChange: change(field),
  });
  const campuses = (tenant.data?.campuses ?? []).filter(
    (row) => row.institutionId === institutionId,
  );

  const orNull = (value: string) => value.trim() || null;
  const base = {
    campusId: orNull(values.campusId),
    legalName: values.legalName,
    preferredName: orNull(values.preferredName),
    learnerNumber: values.learnerNumber,
    admissionDate: values.admissionDate,
  };
  const contact = {
    dateOfBirth: values.dateOfBirth,
    email: orNull(values.email),
    phone: orNull(values.phone.replace(/[\s()-]/g, "")),
  };

  /** Shows the wrong fields; true when there is one. */
  function refuse(issues: readonly { readonly path: readonly PropertyKey[] }[]) {
    const wrong: Errors = {};
    const group: EnrolErrors = {};
    for (const { path } of issues) {
      const [name, inner] = path.map(String);
      if (name === "enrolment" && inner === "effectiveFrom")
        group.effectiveFrom = "common.required";
      else if (name !== undefined && isField(name)) {
        wrong[name] = fieldKey(values[name], INVALID[name]);
      }
    }
    setErrors(wrong);
    setGroupErrors(group);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAlert(null);
    try {
      if (learner) {
        const parsed = LearnerUpdateSchema.safeParse(hidesContact ? base : { ...base, ...contact });
        if (!parsed.success) return refuse(parsed.error.issues);
        refuse([]);
        await update.mutateAsync(parsed.data);
        toast.show({ tone: "success", title: t("m13.write.saved") });
        return onClose();
      }
      const parsed = LearnerInputSchema.safeParse({
        ...base,
        ...contact,
        institutionId,
        enrolment: enrolment.classGroupId === "" ? null : enrolInput(enrolment),
        isAnotherPerson: isAnother,
      });
      if (!parsed.success) return refuse(parsed.error.issues);
      refuse([]);
      if (!isAnother) {
        const { legalName, dateOfBirth } = parsed.data;
        const found = await check.mutateAsync({ legalName, dateOfBirth });
        setMatches(found.matches);
        if (found.matches.length > 0) return;
      }
      const saved = await create.mutateAsync(parsed.data);
      toast.show({ tone: "success", title: t("m13.write.added") });
      onClose();
      onSaved?.(saved.learner.id);
    } catch (error) {
      const refused = refusedPath(error);
      const path = refused?.path ?? "";
      const group = path.startsWith("enrolment.")
        ? enrolErrors(path.slice("enrolment.".length), refused!.conflict)
        : null;
      if (group) setGroupErrors(group);
      else if (path === "learnerNumber" && refused!.conflict) {
        setErrors({ learnerNumber: "m13.write.numberTaken" });
      } else if (isField(path)) setErrors({ [path]: INVALID[path] });
      else setAlert("m13.write.failed");
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => !open && onClose()}
      size="lg"
      title={learner ? t("m13.write.edit") : t("m13.write.add")}
      footer={
        <FormFooter
          form={FORM}
          online={online}
          busy={create.isPending || update.isPending || check.isPending}
          disabled={matches.length > 0 && !isAnother}
          submitLabel={learner ? t("common.save") : t("m13.write.add")}
          onClose={onClose}
        />
      }
    >
      <form id={FORM} onSubmit={(e) => void submit(e)} noValidate className="space-y-5">
        <FormAlert messageKey={alert} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label={t("m13.write.name")} required maxLength={200} {...text("legalName")} />
          <Input label={t("m13.write.preferred")} maxLength={200} {...text("preferredName")} />
          {!hidesContact && (
            <>
              <Input
                type="date"
                label={t("m13.profile.dateOfBirth")}
                required
                max={today}
                {...text("dateOfBirth")}
              />
              <Input type="email" label={t("m13.profile.email")} {...text("email")} />
              <Input
                type="tel"
                dir="ltr"
                label={t("m13.profile.phone")}
                description={t("m13.write.phoneHint")}
                {...text("phone")}
              />
            </>
          )}
        </div>
        {hidesContact && (
          <p className="text-body-sm text-text-secondary">{t("m13.write.hidden")}</p>
        )}
        {matches.length > 0 && (
          <div
            role="alert"
            className="space-y-3 rounded-md border border-border-default bg-warning-subtle p-3"
          >
            <p className="text-body-sm font-medium text-warning-text">{t("m13.write.matches")}</p>
            <ul className="space-y-1">
              {matches.map((row) => (
                <li key={row.learnerId}>
                  <Link
                    to={`/learners?learner=${encodeURIComponent(row.learnerId)}`}
                    className="text-body-sm font-medium text-text-primary underline"
                    onClick={onClose}
                  >
                    {row.name} ({row.learnerNumber})
                  </Link>
                </li>
              ))}
            </ul>
            <Checkbox
              label={t("m13.write.another")}
              checked={isAnother}
              onCheckedChange={(checked) => setIsAnother(checked === true)}
            />
          </div>
        )}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {!learner && institutions.length > 1 && (
            <Select
              label={t("m15.write.institution")}
              required
              options={institutionOptions(institutions)}
              value={institutionId}
              onChange={(e) => {
                setChosen(e.target.value);
                setValues({ ...values, campusId: "" });
                setEnrolment({ ...enrolment, classGroupId: "" });
              }}
            />
          )}
          <Select
            label={t("m13.write.campus")}
            options={[
              { value: "", label: t("m13.write.noCampus") },
              ...campuses.map((row) => ({ value: row.id, label: row.name })),
            ]}
            {...text("campusId")}
          />
          <Input
            label={t("m13.profile.learnerNumber")}
            required
            maxLength={40}
            {...text("learnerNumber")}
          />
          <Input
            type="date"
            label={t("m13.profile.admissionDate")}
            required
            {...text("admissionDate")}
          />
        </div>
        {!learner && (
          <EnrolFields
            institutionId={institutionId}
            values={enrolment}
            errors={groupErrors}
            optional
            onChange={(next) => setEnrolment({ ...enrolment, ...next })}
          />
        )}
      </form>
    </Modal>
  );
}
