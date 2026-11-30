import {
  InterventionCreateSchema,
  InterventionKindSchema,
  InterventionStatusSchema,
  InterventionUpdateSchema,
  type Intervention,
  type InterventionKind,
  type InterventionStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useCreateIntervention, useUpdateIntervention } from "@nexus/services";
import { Button, Checkbox, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";

const inputClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";

type Field = "title" | "plan" | "startOn" | "reviewOn" | "outcome";
const ERROR_KEY: Readonly<Record<Field, MessageKey>> = {
  title: "m46.form.titleError",
  plan: "m46.form.planError",
  startOn: "m46.form.startError",
  reviewOn: "m46.form.reviewError",
  outcome: "m46.intervention.errors.outcome",
};

function localToday() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
}

type Props =
  | { learnerId: string; riskScoreId: string; staffProfileId: string; intervention?: undefined }
  | { intervention: Intervention };

/** Plans a new intervention, or moves an open one forward (`intervention` given). Online only. */
export function InterventionForm(props: Props) {
  const t = useText();
  const prefix = useId();
  const create = useCreateIntervention();
  const update = useUpdateIntervention();
  const existing = props.intervention;
  const [kind, setKind] = useState<InterventionKind>("meeting");
  const [title, setTitle] = useState("");
  const [plan, setPlan] = useState("");
  const [startOn, setStartOn] = useState(localToday);
  const [reviewOn, setReviewOn] = useState("");
  const [linked, setLinked] = useState(true);
  const [status, setStatus] = useState<InterventionStatus>(existing?.status ?? "planned");
  const [outcome, setOutcome] = useState("");
  const [errors, setErrors] = useState<readonly Field[]>([]);
  const [failure, setFailure] = useState<"closed" | "failed" | "saved" | null>(null);
  const pending = create.isPending || update.isPending;

  const fail = (err: unknown) => {
    if (err instanceof ApiRequestError && err.status === 409) return setFailure("closed");
    if (err instanceof ApiRequestError && err.status === 422) {
      const paths = (err.error.details ?? []).map((d) => d.path?.split(".")[0]);
      const fields = (Object.keys(ERROR_KEY) as Field[]).filter((f) => paths.includes(f));
      if (fields.length > 0) return setErrors(fields);
    }
    setFailure("failed");
  };
  const fieldsOf = (issues: readonly { path: readonly PropertyKey[] }[]) =>
    issues.map((i) => i.path[0]).filter((p): p is Field => p !== undefined && p in ERROR_KEY);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    setFailure(null);
    const note = (value: string) => (value.trim() ? value.trim() : null);
    if (existing) {
      const parsed = InterventionUpdateSchema.safeParse({
        status,
        reviewOn: existing.reviewOn,
        outcome: note(outcome),
      });
      if (!parsed.success) return setErrors(fieldsOf(parsed.error.issues));
      setErrors([]);
      update.mutate({ interventionId: existing.id, input: parsed.data }, { onError: fail });
      return;
    }
    const parsed = InterventionCreateSchema.safeParse({
      learnerId: props.learnerId,
      riskScoreId: linked ? props.riskScoreId : null,
      kind,
      title,
      plan: plan.trim(),
      ownerStaffProfileId: props.staffProfileId,
      startOn,
      reviewOn: reviewOn || null,
    });
    if (!parsed.success) return setErrors(fieldsOf(parsed.error.issues));
    setErrors([]);
    create.mutate(
      { input: parsed.data },
      {
        onSuccess: () => {
          setTitle("");
          setPlan("");
          setReviewOn("");
          setFailure("saved");
        },
        onError: fail,
      },
    );
  }

  const describe = (field: Field) =>
    errors.includes(field)
      ? { "aria-invalid": true as const, "aria-describedby": prefix + field }
      : {};
  const errorFor = (field: Field) =>
    errors.includes(field) && (
      <p role="alert" id={prefix + field} className="text-body-sm text-danger-text">
        {t(ERROR_KEY[field])}
      </p>
    );
  const text = (
    label: MessageKey,
    field: Field,
    value: string,
    set: (v: string) => void,
    max: number,
  ) => (
    <>
      <label className="block">
        {t(label)}
        <textarea
          rows={2}
          maxLength={max}
          className={inputClass}
          value={value}
          {...describe(field)}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {errorFor(field)}
    </>
  );

  return (
    <form
      className={
        existing ? "space-y-2 pt-2" : "space-y-3 rounded-lg border border-border-default p-4"
      }
      noValidate
      onSubmit={submit}
    >
      {!existing && (
        <h2 className="text-section-title font-semibold text-text-primary">
          {t("m46.form.title")}
        </h2>
      )}
      <fieldset className="min-w-0 space-y-3" disabled={pending}>
        {existing ? (
          <>
            <Select
              label={t("m46.intervention.newStatus")}
              value={status}
              options={InterventionStatusSchema.options.map((value) => ({
                value,
                label: t(`m46.interventionStatus.${camel(value)}`),
              }))}
              onChange={(e) => setStatus(InterventionStatusSchema.parse(e.target.value))}
            />
            {text("m46.intervention.outcome", "outcome", outcome, setOutcome, 2000)}
          </>
        ) : (
          <>
            <Select
              label={t("m46.form.kind")}
              value={kind}
              options={InterventionKindSchema.options.map((value) => ({
                value,
                label: t(`m46.kind.${camel(value)}`),
              }))}
              onChange={(e) => setKind(InterventionKindSchema.parse(e.target.value))}
            />
            <label className="block">
              {t("m46.form.name")}
              <input
                maxLength={200}
                className={inputClass}
                value={title}
                {...describe("title")}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            {errorFor("title")}
            {text("m46.form.plan", "plan", plan, setPlan, 2000)}
            {(["startOn", "reviewOn"] as const).map((field) => (
              <div key={field}>
                <label className="block">
                  {t(field === "startOn" ? "m46.form.start" : "m46.form.review")}
                  <input
                    type="date"
                    className={inputClass}
                    value={field === "startOn" ? startOn : reviewOn}
                    {...describe(field)}
                    onChange={(e) =>
                      (field === "startOn" ? setStartOn : setReviewOn)(e.target.value)
                    }
                  />
                </label>
                {errorFor(field)}
              </div>
            ))}
            <Checkbox
              label={t("m46.form.linked")}
              checked={linked}
              onCheckedChange={(v) => setLinked(v === true)}
            />
          </>
        )}
        {failure && (
          <p
            role={failure === "saved" ? "status" : "alert"}
            className={
              failure === "saved"
                ? "text-body-sm text-text-primary"
                : "text-body-sm text-danger-text"
            }
          >
            {t(`m46.form.result.${failure}`)}
          </p>
        )}
        <Button type="submit" variant={existing ? "secondary" : "primary"} className="min-h-11">
          {t(existing ? "m46.intervention.update" : "m46.form.save")}
        </Button>
      </fieldset>
    </form>
  );
}
