import type { TestAnswerInput } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useSubmitAttempt } from "@nexus/services";
import { Button, Card } from "@nexus/ui-core";
import { CheckCircle2, Circle, Flag } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { QuestionAnswer, useAnswerSaves } from "./QuestionAnswer";
import { SubmitDialog, useAttemptSession } from "./SubmitDialog";

const blank: TestAnswerInput = {
  selectedOptionIds: [],
  textAnswer: null,
  numericAnswer: null,
  flagged: false,
};
const answered = (a: TestAnswerInput) =>
  a.selectedOptionIds.length > 0 || Boolean(a.textAnswer?.trim()) || a.numericAnswer !== null;

export function TakeTest({
  attemptId,
  title,
  testId,
}: {
  attemptId: string;
  title: string;
  testId: string;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const number = (n: number) => formatNumber(n, isPseudoLocale(locale) ? SOURCE_LOCALE : locale);
  const { queue, delivery, result, setResult } = useAttemptSession(testId, attemptId);
  const { mutateAsync: submit } = useSubmitAttempt();
  const [index, setIndex] = useState(0);
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const submitting = useRef(false);
  const autoSubmitted = useRef(false);
  const [now, setNow] = useState(Date.now);
  const deadline = delivery.data?.deadlineAt ? Date.parse(delivery.data.deadlineAt) : null;
  const seconds = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  const { drafts, states, save, flush, expired } = useAnswerSaves(attemptId);
  const locked = busy || expired || seconds === 0;

  const finish = useCallback(
    async (atDeadline: boolean) => {
      if (submitting.current) return;
      submitting.current = true;
      setBusy(true);
      setDialog(false);
      setSubmitError(false);
      try {
        const saved = await flush();
        if (!saved && !atDeadline) {
          setSubmitError(true);
          return;
        }
        const response = await submit({ attemptId });
        setResult(response.queued ? "queued" : response.data);
      } catch {
        setSubmitError(true);
      } finally {
        submitting.current = false;
        setBusy(false);
      }
    },
    [attemptId, flush, setResult, submit],
  );

  useEffect(() => {
    if (deadline === null || result) return;
    let timer: number;
    const tick = () => {
      window.clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      const left = deadline - time;
      if (left > 0) timer = window.setTimeout(tick, left % 1000 || 1000);
    };
    tick();
    window.addEventListener("focus", tick);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", tick);
    };
  }, [deadline, result]);

  useEffect(() => {
    if ((seconds === 0 || expired) && !result && !busy && !autoSubmitted.current) {
      autoSubmitted.current = true;
      void finish(true);
    }
  }, [seconds, expired, result, busy, finish]);

  if (result)
    return (
      <Card
        headingAs="h2"
        title={t(result === "queued" ? "m33.take.submitQueued" : "m33.attemptStatus.submitted")}
      >
        <p>{title}</p>
        {result !== "queued" && (
          <p>
            {result.scorePoints === null
              ? t("m33.take.hidden")
              : t("m33.attempts.score", {
                  score: t("m33.attempts.scoreValue", {
                    score: number(result.scorePoints),
                    max: number(result.maxPoints),
                  }),
                })}
          </p>
        )}
      </Card>
    );
  if (!delivery.data)
    return delivery.isError ? (
      <div role="alert">
        {t("common.error")}{" "}
        <Button onClick={() => void delivery.refetch()}>{t("common.retry")}</Button>
      </div>
    ) : (
      <p role="status">{t("common.loading")}</p>
    );

  const entries = delivery.data.sections.flatMap((section) =>
    section.items.map((item) => ({ section, item })),
  );
  const stored = new Map(delivery.data.answers.map((a) => [a.itemId, a]));
  const getAnswer = (id: string) =>
    drafts[id] ?? queue.answers.get(id)?.input ?? stored.get(id) ?? blank;
  const current = entries[index];
  const warning = seconds === null || seconds === 0 || seconds > 300 ? null : seconds <= 60 ? 1 : 5;
  const currentId = current?.item.id;
  const queued = currentId ? queue.answers.get(currentId) : undefined;
  const draftState = currentId ? states[currentId] : undefined;
  const remote = currentId ? stored.get(currentId) : undefined;
  const draft = currentId ? drafts[currentId] : undefined;
  const synced =
    draft &&
    remote &&
    draft.flagged === remote.flagged &&
    draft.numericAnswer === remote.numericAnswer &&
    draft.textAnswer === remote.textAnswer &&
    draft.selectedOptionIds.join("|") === remote.selectedOptionIds.join("|");
  const state =
    draftState === "saving"
      ? draftState
      : queued?.failed
        ? "failed"
        : queued
          ? "queued"
          : draftState === "queued" && synced
            ? "saved"
            : draftState;
  const status =
    state === "queued"
      ? "m33.take.queued"
      : state === "failed"
        ? "m33.take.failed"
        : state === "saving"
          ? "m33.take.saving"
          : "m33.take.saved";

  return (
    <Card headingAs="h2" title={title}>
      <div className="min-w-0 space-y-4">
        <p role="timer">
          {seconds === null
            ? t("m33.view.noTimeLimit")
            : t("m33.take.time", {
                minutes: number(Math.floor(seconds / 60)),
                seconds: number(seconds % 60),
              })}
        </p>
        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {warning && t("m33.take.warning", { minutes: warning })}
        </p>
        {(expired || seconds === 0) && <p role="status">{t("m33.take.expired")}</p>}
        <nav aria-label={t("m33.take.items")} className="flex flex-wrap gap-2">
          {entries.map(({ item }, i) => {
            const a = getAnswer(item.id);
            const Icon = answered(a) ? CheckCircle2 : Circle;
            return (
              <Button
                key={item.id}
                aria-current={index === i ? "step" : undefined}
                onClick={() => setIndex(i)}
              >
                {number(i + 1)} <Icon aria-hidden="true" className="size-4" />{" "}
                {t(answered(a) ? "m33.take.answered" : "m33.take.unanswered")}
                {a.flagged && (
                  <>
                    <Flag aria-hidden="true" className="size-4" /> {t("m33.take.flagged")}
                  </>
                )}
              </Button>
            );
          })}
        </nav>
        {current && (
          <>
            <h3 className="break-words font-semibold">{current.section.title}</h3>
            <p>
              {t("m33.take.item", { current: number(index + 1), total: number(entries.length) })}
            </p>
            <p>{t("m33.take.points", { points: number(current.item.maxPoints) })}</p>
            {current.item.negativePoints > 0 && (
              <p>{t("m33.take.penalty", { points: number(current.item.negativePoints) })}</p>
            )}
            <QuestionAnswer
              key={current.item.id}
              item={current.item}
              answer={getAnswer(current.item.id)}
              disabled={locked}
              onChange={(answer, debounce) => save(current.item.id, answer, debounce)}
            />
            <Button
              aria-pressed={getAnswer(current.item.id).flagged}
              disabled={locked}
              onClick={() =>
                save(current.item.id, {
                  ...getAnswer(current.item.id),
                  flagged: !getAnswer(current.item.id).flagged,
                })
              }
            >
              {t("m33.take.flag")}
            </Button>
            {(state || stored.has(current.item.id)) && <p role="status">{t(status)}</p>}
            {state === "failed" && (
              <Button
                disabled={locked}
                onClick={() => save(current.item.id, getAnswer(current.item.id))}
              >
                {t("common.retry")}
              </Button>
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={index === 0} onClick={() => setIndex(index - 1)}>
                {t("m33.take.previous")}
              </Button>
              <Button disabled={index + 1 >= entries.length} onClick={() => setIndex(index + 1)}>
                {t("common.next")}
              </Button>
            </div>
          </>
        )}
        {submitError && <p role="alert">{t("m33.take.submitError")}</p>}
        <Button disabled={busy} onClick={() => (locked ? void finish(true) : setDialog(true))}>
          {t("m33.take.submit")}
        </Button>
      </div>
      {dialog && (
        <SubmitDialog
          unanswered={entries.filter(({ item }) => !answered(getAnswer(item.id))).length}
          flagged={entries.filter(({ item }) => getAnswer(item.id).flagged).length}
          onCancel={() => setDialog(false)}
          onConfirm={() => void finish(false)}
        />
      )}
    </Card>
  );
}

export function useTestWindow(opens?: string, closes?: string) {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => {
      setOnline(navigator.onLine);
      setNow(Date.now());
    };
    const next = [opens, closes].map((date) => Date.parse(date ?? "")).filter((time) => time > now);
    const timer = next.length
      ? window.setTimeout(
          refresh,
          Math.min(2147483647, Math.max(0, Math.min(...next) - Date.now())),
        )
      : undefined;
    for (const event of ["online", "offline", "focus"]) window.addEventListener(event, refresh);
    return () => {
      window.clearTimeout(timer);
      for (const event of ["online", "offline", "focus"])
        window.removeEventListener(event, refresh);
    };
  }, [opens, closes, now]);
  return { online, now };
}
