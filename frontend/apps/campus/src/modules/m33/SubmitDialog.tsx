import { TestAnswerInputSchema, type TestAnswerInput, type TestAttempt } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAttemptDelivery, useLocalOutbox, useTestAttempts } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useEffect, useId, useRef, useState } from "react";

type Props = {
  unanswered: number;
  flagged: number;
  onCancel: () => void;
  onConfirm: () => void;
};

export function SubmitDialog({ unanswered, flagged, onCancel, onConfirm }: Props) {
  const t = useText();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    if (typeof element.showModal === "function") element.showModal();
    else element.open = true;
    return () => {
      if (typeof element.close === "function") element.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      aria-describedby={id + "-counts"}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto max-w-full space-y-4 rounded-md border border-border-default bg-bg-surface p-4 text-text-primary"
    >
      <h2 id={id} className="text-section-title font-semibold">
        {t("m33.take.confirmTitle")}
      </h2>
      <div id={id + "-counts"}>
        <p>{t("m33.take.unansweredCount", { count: unanswered })}</p>
        <p>{t("m33.take.flaggedCount", { count: flagged })}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
        <Button onClick={onConfirm}>{t("m33.take.confirm")}</Button>
      </div>
    </dialog>
  );
}

function useQueuedAttempt(attemptId: string) {
  const { entries } = useLocalOutbox();
  const answers = new Map<string, { input: TestAnswerInput; failed: boolean }>();
  let submission = false;
  const ordered = entries
    .filter((entry) => entry.moduleId === "M33")
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const { operation, payload, status } of ordered) {
    if (
      !payload ||
      typeof payload !== "object" ||
      !("attemptId" in payload) ||
      payload.attemptId !== attemptId
    )
      continue;
    if (operation === "attempt.submit") submission = true;
    if (
      operation === "attempt.answer" &&
      "itemId" in payload &&
      typeof payload.itemId === "string" &&
      "input" in payload
    ) {
      const parsed = TestAnswerInputSchema.safeParse(payload.input);
      if (parsed.success)
        answers.set(payload.itemId, {
          input: parsed.data,
          failed: status === "failed" || status === "conflict",
        });
    }
  }
  return { answers, submission };
}

type AttemptReceipt = TestAttempt | "queued" | null;

export function useAttemptSession(testId: string, attemptId: string) {
  const queue = useQueuedAttempt(attemptId);
  const [receipt, setResult] = useState<AttemptReceipt>(null);
  const waiting = receipt === "queued" || queue.submission;
  const attempts = useTestAttempts(waiting ? testId : null);
  const confirmed = attempts.data?.items.find(
    (a) => a.id === attemptId && a.status !== "in_progress",
  );
  const result: AttemptReceipt = waiting ? (confirmed ?? "queued") : receipt;
  const delivery = useAttemptDelivery(result ? null : attemptId);
  useEffect(() => {
    if (queue.submission) setResult((old) => old ?? "queued");
  }, [queue.submission]);
  const outstanding = queue.answers.size + Number(queue.submission);
  const previousCount = useRef(outstanding);
  const refresh = waiting ? attempts.refetch : delivery.refetch;
  useEffect(() => {
    if (previousCount.current > outstanding && navigator.onLine) void refresh();
    previousCount.current = outstanding;
  }, [outstanding, refresh]);
  return { queue, delivery, result, setResult };
}
