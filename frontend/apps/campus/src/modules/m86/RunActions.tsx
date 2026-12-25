import type { RolloverRun } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useCalendars, useRolloverStep, type RolloverStep } from "@nexus/services";
import { Button, Modal, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { daysUntil, today } from "./dates";

interface Props {
  readonly run: RolloverRun;
  readonly online: boolean;
  /** Learners who changed since the dry run: it has to be updated before it is confirmed (D324). */
  readonly changedSince?: number;
}

/** Why the server refused a step, by the path of its answer. */
const REFUSED: Record<string, MessageKey> = {
  decisions: "m86.confirm.stale",
  learners: "m86.rollback.changed",
  rollbackUntil: "m86.rollback.closed",
};

/** Update, discard or confirm a dry run, or roll a completed run back (M86; D84, D324; online only). */
export function RunActions({ run, online, changedSince = 0 }: Props) {
  const t = useText();
  const toast = useToast();
  const act = useRolloverStep();
  const years = useCalendars(run.institutionId);
  const [step, setStep] = useState<Exclude<RolloverStep, "refresh"> | null>(null);
  const [failed, setFailed] = useState<MessageKey | null>(null);
  const isDryRun = run.status === "dry_run_ready";
  const days =
    run.status === "completed" && run.rollbackUntil !== null ? daysUntil(run.rollbackUntil) : 0;
  if (!isDryRun && days <= 0) return null;
  const oldYear = years.data?.items.find((row) => row.id === run.fromAcademicYearId);
  const early = !!oldYear && oldYear.endsOn >= today();

  const send = async (next: RolloverStep) => {
    setFailed(null);
    try {
      await act.mutateAsync({ runId: run.id, step: next });
      toast.show({ tone: "success", title: t(`m86.${next}.done`) });
      setStep(null);
    } catch (error) {
      const path = error instanceof ApiRequestError ? error.error.details?.[0]?.path : undefined;
      setFailed((path && REFUSED[path]) || "m86.actionFailed");
    }
  };
  const open = (next: typeof step) => {
    setFailed(null);
    setStep(next);
  };
  const button = (next: Exclude<RolloverStep, "refresh">, secondary = true) => (
    <Button
      className="min-h-11"
      variant={secondary ? "secondary" : "primary"}
      disabled={!online || (next === "confirm" && changedSince > 0)}
      onClick={() => open(next)}
    >
      {t(`m86.${next}.open`)}
    </Button>
  );
  const problem = failed && (
    <p
      role="alert"
      className="rounded-md border border-danger bg-danger-subtle px-3 py-2 text-body-sm font-medium text-danger-text"
    >
      {t(failed)}
    </p>
  );

  return (
    <div className="space-y-3">
      {isDryRun && changedSince > 0 && (
        <p role="status" className="text-body font-medium text-text-primary">
          {t("m86.refresh.needed", { count: changedSince })}
        </p>
      )}
      {!isDryRun && (
        <p className="text-body-sm text-text-secondary">
          {t("m86.rollback.daysLeft", { count: days })}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {isDryRun ? (
          <>
            {button("confirm", false)}
            <Button
              className="min-h-11"
              variant="secondary"
              disabled={!online}
              loading={act.isPending && step === null}
              onClick={() => void send("refresh")}
            >
              {t("m86.refresh.open")}
            </Button>
            {button("discard")}
          </>
        ) : (
          button("rollback")
        )}
      </div>
      {step === null && problem}
      <Modal
        open={step !== null}
        onOpenChange={(next) => !next && setStep(null)}
        title={step ? t(`m86.${step}.open`) : ""}
        description={
          step === "confirm"
            ? t("m86.confirm.description", { ...run.counts })
            : step
              ? t(`m86.${step}.description`)
              : undefined
        }
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setStep(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              loading={act.isPending}
              disabled={!online}
              onClick={() => step && void send(step)}
            >
              {step ? t(`m86.${step}.open`) : ""}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {step === "confirm" && early && (
            <p className="text-body font-medium text-text-primary">{t("m86.confirm.early")}</p>
          )}
          {problem}
        </div>
      </Modal>
    </div>
  );
}
