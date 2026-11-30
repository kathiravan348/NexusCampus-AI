import {
  GoalProgressInputSchema,
  GoalProgressRatingSchema,
  SupportSessionInputSchema,
  type GoalProgressRating,
  type SupportGoal,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useRecordGoalProgress, useRecordSupportSession } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "./SupportPlanList";

const inputClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";
const NOTE_MAX = 2000;

type Field = "goalId" | "date" | "minutes" | "note" | "rating";
const ERROR_KEY: Readonly<Record<Field, MessageKey>> = {
  goalId: "m38.form.goalError",
  date: "m38.form.dateError",
  minutes: "m38.form.minutesError",
  note: "m38.form.noteError",
  rating: "m38.form.ratingError",
};

function localToday() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n, i) => String(n).padStart(i === 0 ? 4 : 2, "0"))
    .join("-");
}

/** Records a support session or a goal progress rating on an active plan (online only, NEX-275). */
export function SupportRecordForms({
  kind,
  planId,
  startOn,
  goals,
}: {
  kind: "session" | "progress";
  planId: string;
  startOn: string;
  goals: readonly SupportGoal[];
}) {
  const t = useText();
  const online = useOnline();
  const prefix = useId();
  const saveSession = useRecordSupportSession(planId);
  const saveProgress = useRecordGoalProgress(planId);
  const pending = saveSession.isPending || saveProgress.isPending;
  const session = kind === "session";
  const [goalId, setGoalId] = useState(session ? "" : (goals[0]?.id ?? ""));
  const [date, setDate] = useState(localToday);
  const [minutes, setMinutes] = useState("");
  const [rating, setRating] = useState<GoalProgressRating | "">("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<readonly Field[]>([]);
  const [outcome, setOutcome] = useState<"saved" | "inactive" | "failed" | null>(null);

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

  function fail(error: unknown) {
    if (error instanceof ApiRequestError && error.status === 409) return setOutcome("inactive");
    if (error instanceof ApiRequestError && error.status === 422) {
      const paths = (error.error.details ?? []).map((d) => d.path?.split(".")[0]);
      const fields = (Object.keys(ERROR_KEY) as Field[]).filter((f) =>
        paths.includes(f === "date" && !session ? "recordedOn" : f),
      );
      if (fields.length > 0) return setErrors(fields);
    }
    setOutcome("failed");
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!online || pending) return;
    setOutcome(null);
    const found = new Set<Field>();
    if (date < startOn || date > localToday()) found.add("date");
    const trimmed = note.trim() ? note.trim() : null;
    const done = () => {
      setNote("");
      setMinutes("");
      setRating("");
      setOutcome("saved");
    };
    if (session) {
      const parsed = SupportSessionInputSchema.safeParse({
        goalId: goalId || null,
        date,
        minutes: minutes.trim() === "" ? NaN : Number(minutes),
        note: trimmed,
      });
      if (!parsed.success)
        for (const issue of parsed.error.issues) found.add(issue.path[0] as Field);
      setErrors([...found]);
      if (!parsed.success || found.size > 0) return;
      saveSession.mutate({ input: parsed.data }, { onSuccess: done, onError: fail });
      return;
    }
    const parsed = GoalProgressInputSchema.safeParse({ recordedOn: date, rating, note: trimmed });
    if (!parsed.success)
      for (const issue of parsed.error.issues)
        found.add(issue.path[0] === "recordedOn" ? "date" : (issue.path[0] as Field));
    if (!goalId) found.add("goalId");
    setErrors([...found]);
    if (!parsed.success || found.size > 0) return;
    saveProgress.mutate({ goalId, input: parsed.data }, { onSuccess: done, onError: fail });
  }

  const goalOptions = goals.map((g) => ({ value: g.id, label: g.statement }));
  return (
    <form
      className="space-y-3 rounded-lg border border-border-default p-4"
      noValidate
      onSubmit={submit}
    >
      <h3 className="font-semibold text-text-primary">
        {t(session ? "m38.form.sessionTitle" : "m38.form.progressTitle")}
      </h3>
      <fieldset className="min-w-0 space-y-3" disabled={pending}>
        <Select
          label={t("m38.form.goal")}
          value={goalId}
          {...describe("goalId")}
          options={
            session ? [{ value: "", label: t("m38.session.noGoal") }, ...goalOptions] : goalOptions
          }
          onChange={(e) => setGoalId(e.target.value)}
        />
        {errorFor("goalId")}
        <label className="block">
          {t(session ? "m38.form.date" : "m38.form.recordedOn")}
          <input
            type="date"
            className={inputClass}
            value={date}
            {...describe("date")}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        {errorFor("date")}
        {session ? (
          <>
            <label className="block">
              {t("m38.form.minutes")}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={600}
                className={inputClass}
                value={minutes}
                {...describe("minutes")}
                onChange={(e) => setMinutes(e.target.value)}
              />
            </label>
            {errorFor("minutes")}
          </>
        ) : (
          <fieldset className="min-w-0 space-y-2" {...describe("rating")}>
            <legend className="text-text-primary">{t("m38.form.rating")}</legend>
            <div className="flex flex-wrap gap-2">
              {GoalProgressRatingSchema.options.map((value) => (
                <label
                  key={value}
                  className="flex min-h-11 items-center gap-2 rounded-md border border-border-default px-3"
                >
                  <input
                    type="radio"
                    name={prefix + "rating"}
                    value={value}
                    checked={rating === value}
                    onChange={() => setRating(value)}
                  />
                  {t(`m38.rating.${camel(value)}`)}
                </label>
              ))}
            </div>
            {errorFor("rating")}
          </fieldset>
        )}
        <label className="block">
          {t("m38.form.note")}
          <textarea
            rows={3}
            maxLength={NOTE_MAX}
            className={inputClass}
            value={note}
            {...describe("note")}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <p className="text-body-sm text-text-secondary">
          {t("m38.form.noteCount", { count: note.length, max: NOTE_MAX })}
        </p>
        {errorFor("note")}
        {outcome && (
          <p
            role={outcome === "saved" ? "status" : "alert"}
            className={
              outcome === "saved"
                ? "text-body-sm text-text-primary"
                : "text-body-sm text-danger-text"
            }
          >
            {t(`m38.form.${outcome}`)}
          </p>
        )}
        {!online && <p className="text-body-sm text-text-secondary">{t("m38.form.offline")}</p>}
        <Button type="submit" className="min-h-11" disabled={!online}>
          {t(session ? "m38.form.saveSession" : "m38.form.saveProgress")}
        </Button>
      </fieldset>
    </form>
  );
}
