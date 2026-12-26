import type { Exam, ExamStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useIssueHallTickets, useMoveExam } from "@nexus/services";
import { Button, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, refusedPath } from "../m15/structureForm";
import { PlanJourneyLink } from "../m66/OccasionPicker";

interface Step {
  readonly to: ExamStatus;
  readonly label: MessageKey;
  readonly back?: true;
}
const STEPS: Record<ExamStatus, readonly Step[]> = {
  planned: [{ to: "scheduled", label: "m21.steps.finalise" }],
  scheduled: [
    { to: "running", label: "m21.steps.start" },
    { to: "planned", label: "m21.steps.replan", back: true },
  ],
  running: [
    { to: "results_pending", label: "m21.steps.finish" },
    { to: "scheduled", label: "m21.steps.notStarted", back: true },
  ],
  results_pending: [
    { to: "published", label: "m21.steps.publish" },
    { to: "running", label: "m21.steps.resume", back: true },
  ],
  published: [{ to: "results_pending", label: "m21.steps.withdraw", back: true }],
};

export interface ExamActionsProps {
  readonly exam: Exam;
  readonly online: boolean;
  readonly onEdit: () => void;
  readonly onAddPaper: () => void;
}

/** What the exam office can do next with the chosen exam (NEX-812). */
export function ExamActions({ exam, online, onEdit, onAddPaper }: ExamActionsProps) {
  const t = useText();
  const toast = useToast();
  const move = useMoveExam();
  const issue = useIssueHallTickets();
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const [issued, setIssued] = useState<number | null>(null);
  const off = !online || move.isPending || issue.isPending;

  async function go(status: ExamStatus) {
    setAlert(null);
    setIssued(null);
    try {
      await move.mutateAsync({ id: exam.id, status });
      toast.show({ tone: "success", title: t("m15.write.saved") });
    } catch (error) {
      const notReady = refusedPath(error)?.path === "papers";
      setAlert(notReady ? "m21.steps.notReady" : "m15.write.saveFailed");
    }
  }
  async function tickets() {
    setAlert(null);
    try {
      setIssued((await issue.mutateAsync(exam.id)).issued);
    } catch {
      setAlert("m15.write.saveFailed");
    }
  }

  return (
    <div className="space-y-3">
      <FormAlert messageKey={alert} />
      <div className="flex flex-wrap gap-2">
        {exam.status === "planned" && (
          <>
            <Button size="sm" variant="secondary" disabled={off} onClick={onAddPaper}>
              {t("m21.setup.addPaper")}
            </Button>
            <Button size="sm" variant="secondary" disabled={off} onClick={onEdit}>
              {t("m21.setup.editExam")}
            </Button>
          </>
        )}
        {(exam.status === "scheduled" || exam.status === "running") && (
          <Button size="sm" variant="secondary" disabled={off} onClick={() => void tickets()}>
            {t("m21.steps.tickets")}
          </Button>
        )}
        <PlanJourneyLink kind="exam" sourceId={exam.id} disabled={!online} />
        {STEPS[exam.status].map((step) => (
          <Button
            key={step.to}
            size="sm"
            variant={step.back ? "secondary" : "primary"}
            disabled={off}
            onClick={() => void go(step.to)}
          >
            {t(step.label)}
          </Button>
        ))}
      </div>
      {exam.status === "planned" && (
        <p className="text-body-sm text-text-secondary">{t("m21.steps.rule")}</p>
      )}
      {issued !== null && <p role="status">{t("m21.steps.issued", { count: issued })}</p>}
    </div>
  );
}
