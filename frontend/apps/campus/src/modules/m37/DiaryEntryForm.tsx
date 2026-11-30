import {
  DiaryAmountSchema,
  DiaryEntryInputSchema,
  DiaryEntryKindSchema,
  NappyStateSchema,
  type DiaryEntry,
  type DiaryEntryInput,
  type DiaryEntryKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, type OutboxMutationResult } from "@nexus/services";
import { Button, Checkbox } from "@nexus/ui-core";
import { useId, useState, type FormEvent, type ReactNode } from "react";

const inputClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";
const NOTE_MAX = 500;
const MINUTE_MS = 60_000;
const WEEK_MS = 7 * 24 * 60 * MINUTE_MS;

type Field = "occurredAt" | "amount" | "napEndedAt" | "nappyState" | "note";
const FIELDS: readonly Field[] = ["occurredAt", "amount", "napEndedAt", "nappyState", "note"];
const ERROR_KEY: Readonly<Record<Field, MessageKey>> = {
  occurredAt: "m37.form.timeError",
  amount: "m37.form.amountError",
  napEndedAt: "m37.form.napEndError",
  nappyState: "m37.form.nappyError",
  note: "m37.form.noteError",
};

/** Local wall-clock time `HH:MM` now. */
function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** Device-local `date` + `HH:MM` as a UTC instant, or "" when incomplete. */
function toUtc(date: string, time: string) {
  if (!time) return "";
  const at = new Date(`${date}T${time}`);
  return Number.isFinite(at.valueOf()) ? at.toISOString() : "";
}

export type RecordDiary = (input: DiaryEntryInput) => Promise<OutboxMutationResult<DiaryEntry>>;

export function DiaryEntryForm({
  learnerId,
  date,
  record,
  onCancel,
  onSaved,
}: {
  learnerId: string;
  date: string;
  record: RecordDiary;
  onCancel: () => void;
  onSaved: (queued: boolean) => void;
}) {
  const t = useText();
  const prefix = useId();
  const [kind, setKind] = useState<DiaryEntryKind>("meal");
  const [time, setTime] = useState(nowTime);
  const [amount, setAmount] = useState("");
  const [napEnd, setNapEnd] = useState("");
  const [nappy, setNappy] = useState("");
  const [note, setNote] = useState("");
  const [shared, setShared] = useState(false);
  const [errors, setErrors] = useState<readonly Field[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFailed(false);
    const occurredAt = toUtc(date, time);
    const draft = {
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
      learnerId,
      kind,
      occurredAt,
      amount: kind === "meal" || kind === "drink" ? amount || null : null,
      napEndedAt: kind === "nap" ? toUtc(date, napEnd) || null : null,
      nappyState: kind === "nappy" ? nappy || null : null,
      note: note.trim() ? note.trim() : null,
      sharedWithFamily: shared,
    };
    const parsed = DiaryEntryInputSchema.safeParse(draft);
    const found = new Set<Field>();
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const field = FIELDS.find((f) => f === issue.path[0]);
        if (field) found.add(field);
      }
    }
    const age = Date.now() - Date.parse(occurredAt);
    if (occurredAt && (age < -5 * MINUTE_MS || age > WEEK_MS)) found.add("occurredAt");
    if (!parsed.success || found.size > 0) {
      setErrors(found.size > 0 ? [...found] : ["occurredAt"]);
      return;
    }
    setErrors([]);
    setBusy(true);
    try {
      const result = await record(parsed.data);
      onSaved(result.queued);
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 422) {
        const paths = (error.error.details ?? []).map((d) => d.path?.split(".")[0]);
        const fields = FIELDS.filter((f) => paths.includes(f));
        if (fields.length > 0) setErrors(fields);
        else setFailed(true);
      } else {
        setFailed(true);
      }
    } finally {
      setBusy(false);
    }
  }

  const radios = <T extends string>(
    legend: string,
    name: string,
    values: readonly T[],
    value: string,
    onChange: (next: T) => void,
    label: (v: T) => string,
    field?: Field,
  ): ReactNode => (
    <fieldset className="min-w-0 space-y-2" {...(field ? describe(field) : {})}>
      <legend className="font-semibold text-text-primary">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <label
            key={v}
            className="flex min-h-11 items-center gap-2 rounded-md border border-border-default px-3"
          >
            <input
              type="radio"
              name={prefix + name}
              value={v}
              checked={value === v}
              onChange={() => onChange(v)}
            />
            {label(v)}
          </label>
        ))}
      </div>
      {field && errorFor(field)}
    </fieldset>
  );

  return (
    <form className="space-y-4" noValidate onSubmit={(e) => void submit(e)}>
      <h2 className="text-section-title font-semibold text-text-primary">{t("m37.form.title")}</h2>
      <fieldset className="min-w-0 space-y-4" disabled={busy}>
        {radios(
          t("m37.form.kind"),
          "kind",
          DiaryEntryKindSchema.options,
          kind,
          (v) => {
            setKind(v);
            setErrors([]);
          },
          (v) => t(`m37.kind.${v}`),
        )}
        <label className="block">
          {t("m37.form.time")}
          <input
            type="time"
            className={inputClass}
            value={time}
            {...describe("occurredAt")}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        {errorFor("occurredAt")}
        {(kind === "meal" || kind === "drink") &&
          radios(
            t("m37.amount.label"),
            "amount",
            DiaryAmountSchema.options,
            amount,
            setAmount,
            (v) => t(`m37.amount.${v}`),
            "amount",
          )}
        {kind === "nap" && (
          <>
            <label className="block">
              {t("m37.form.napEnd")}
              <input
                type="time"
                className={inputClass}
                value={napEnd}
                {...describe("napEndedAt")}
                onChange={(e) => setNapEnd(e.target.value)}
              />
            </label>
            {errorFor("napEndedAt")}
          </>
        )}
        {kind === "nappy" &&
          radios(
            t("m37.nappy.label"),
            "nappy",
            NappyStateSchema.options,
            nappy,
            setNappy,
            (v) => t(`m37.nappy.${v}`),
            "nappyState",
          )}
        <label className="block">
          {t("m37.form.note")}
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
          {t("m37.form.noteCount", { count: note.length, max: NOTE_MAX })}
        </p>
        {errorFor("note")}
        <Checkbox
          label={t("m37.form.share")}
          checked={shared}
          onCheckedChange={(v) => setShared(v === true)}
        />
        {failed && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t("m37.form.failed")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t("m37.form.save")}</Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
