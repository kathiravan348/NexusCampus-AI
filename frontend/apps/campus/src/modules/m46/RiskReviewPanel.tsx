import { RiskReviewInputSchema } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { ApiRequestError, useReviewRiskScore, useRiskScore } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { LEVEL_TONE } from "./RiskScoreList";

const inputClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";
const NOTE_MAX = 1000;

/** One AI risk score with every factor explained (A-5) and the human review (A-3). */
export function RiskReviewPanel({ scoreId, canReview }: { scoreId: string; canReview: boolean }) {
  const t = useText();
  const prefix = useId();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const score = useRiskScore(scoreId);
  const review = useReviewRiskScore();
  const [decision, setDecision] = useState<"confirmed" | "dismissed" | "">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<"choose" | "note" | "reviewed" | "failed" | null>(null);

  if (readFailed(score))
    return (
      <EmptyState
        tone="error"
        title={t("m46.review.error")}
        action={<Button onClick={() => void score.refetch()}>{t("common.retry")}</Button>}
      />
    );
  if (!score.data) return <p role="status">{t("common.loading")}</p>;
  const row = score.data;

  function submit(e: FormEvent) {
    e.preventDefault();
    if (review.isPending) return;
    if (!decision) return setError("choose");
    const parsed = RiskReviewInputSchema.safeParse({
      status: decision,
      reviewNote: note.trim() ? note.trim() : null,
    });
    if (!parsed.success) return setError("note");
    setError(null);
    review.mutate(
      { riskScoreId: row.id, input: parsed.data },
      {
        onError: (err) =>
          setError(err instanceof ApiRequestError && err.status === 409 ? "reviewed" : "failed"),
      },
    );
  }

  return (
    <section
      aria-labelledby="m46-review"
      className="space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
    >
      <h2 id="m46-review" className="text-section-title font-semibold text-text-primary">
        {t("m46.review.title")}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={LEVEL_TONE[row.level]}>
          {t("m46.score.level", {
            level: t(`m46.level.${row.level}`),
            score: row.scoreBps / 10000,
          })}
        </Badge>
        <Badge tone="neutral">{t("m46.score.ai")}</Badge>
        <span className="text-body-sm text-text-secondary">
          {t("m46.review.model", { version: row.modelVersion })}
        </span>
      </div>
      <h3 className="font-semibold text-text-primary">{t("m46.review.why")}</h3>
      <ul className="space-y-2">
        {row.factors.map((f) => (
          <li key={f.code} className="space-y-1 border-s-2 border-border-default ps-3">
            <p className="font-semibold text-text-primary">
              {t("m46.review.factor", {
                factor: t(`m46.factor.${camel(f.code)}`),
                weight: f.weightBps / 10000,
              })}
            </p>
            <p className="break-words text-body-sm text-text-primary">{f.detail}</p>
            <p className="text-body-sm text-text-secondary">
              {t("m46.review.source", { module: f.sourceModule })}
            </p>
          </li>
        ))}
      </ul>
      {row.status !== "open" ? (
        <div className="space-y-1">
          <p className="font-semibold text-text-primary">{t(`m46.status.${row.status}`)}</p>
          {row.reviewedAt && (
            <p className="text-body-sm text-text-secondary">
              {t("m46.review.reviewedAt", {
                time: formatDateTime(row.reviewedAt, { locale: safe, timeZone }),
              })}
            </p>
          )}
          {row.reviewNote && (
            <p className="break-words text-body text-text-primary">{row.reviewNote}</p>
          )}
        </div>
      ) : canReview ? (
        <form className="space-y-3" noValidate onSubmit={submit}>
          <fieldset className="min-w-0 space-y-2" disabled={review.isPending}>
            <legend className="text-text-primary">{t("m46.review.decision")}</legend>
            <div className="flex flex-wrap gap-2">
              {(["confirmed", "dismissed"] as const).map((value) => (
                <label
                  key={value}
                  className="flex min-h-11 items-center gap-2 rounded-md border border-border-default px-3"
                >
                  <input
                    type="radio"
                    name={prefix + "decision"}
                    checked={decision === value}
                    onChange={() => setDecision(value)}
                  />
                  {t(`m46.review.${value === "confirmed" ? "confirm" : "dismiss"}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block">
            {t("m46.review.note")}
            <textarea
              rows={3}
              maxLength={NOTE_MAX}
              className={inputClass}
              value={note}
              {...(error === "note" && {
                "aria-invalid": true,
                "aria-describedby": prefix + "err",
              })}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <p className="text-body-sm text-text-secondary">
            {t("m46.review.noteCount", { count: note.length, max: NOTE_MAX })}
          </p>
          {error && (
            <p role="alert" id={prefix + "err"} className="text-body-sm text-danger-text">
              {t(`m46.review.errors.${error}`)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={review.isPending}>
            {t("m46.review.save")}
          </Button>
        </form>
      ) : (
        <p className="text-body-sm text-text-secondary">{t("m46.status.open")}</p>
      )}
    </section>
  );
}
