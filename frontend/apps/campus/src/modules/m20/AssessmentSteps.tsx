import type { Assessment, AssessmentStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMoveAssessment } from "@nexus/services";
import { Button, useToast } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, refusedPath } from "../m15/structureForm";

interface Step {
  readonly to: AssessmentStatus;
  readonly label: MessageKey;
  /** Only for staff who manage the academic structure. */
  readonly head?: true;
  readonly back?: true;
}
const STEPS: Record<AssessmentStatus, readonly Step[]> = {
  draft: [{ to: "open", label: "m20.steps.open" }],
  open: [
    { to: "marking", label: "m20.steps.marking" },
    { to: "draft", label: "m20.steps.draft", back: true },
  ],
  marking: [
    { to: "moderated", label: "m20.steps.moderate", head: true },
    { to: "open", label: "m20.steps.reopen", back: true },
  ],
  moderated: [
    { to: "published", label: "m20.steps.publish", head: true },
    { to: "marking", label: "m20.steps.unlock", head: true, back: true },
  ],
  published: [{ to: "moderated", label: "m20.steps.withdraw", head: true, back: true }],
};

export interface AssessmentStepsProps {
  readonly assessment: Assessment;
  readonly isHead: boolean;
  readonly online: boolean;
  readonly onEdit: () => void;
}

/** The next steps of the chosen assessment, and its edit button (NEX-810). */
export function AssessmentSteps({ assessment, isHead, online, onEdit }: AssessmentStepsProps) {
  const t = useText();
  const toast = useToast();
  const move = useMoveAssessment();
  const [alert, setAlert] = useState<MessageKey | null>(null);
  const steps = STEPS[assessment.status].filter((step) => isHead || !step.head);
  const closed = assessment.status === "moderated" || assessment.status === "published";

  async function go(status: AssessmentStatus) {
    setAlert(null);
    try {
      await move.mutateAsync({ id: assessment.id, status });
      toast.show({ tone: "success", title: t("m15.write.saved") });
    } catch (error) {
      const missing = refusedPath(error)?.path === "marks";
      setAlert(
        !missing
          ? "m15.write.saveFailed"
          : status === "draft"
            ? "m20.steps.hasMarks"
            : "m20.steps.marksMissing",
      );
    }
  }

  return (
    <div className="space-y-3">
      <FormAlert messageKey={alert} />
      <div className="flex flex-wrap gap-2">
        {steps.map((step) => (
          <Button
            key={step.to}
            size="sm"
            variant={step.back ? "secondary" : "primary"}
            disabled={!online || move.isPending}
            onClick={() => void go(step.to)}
          >
            {t(step.label)}
          </Button>
        ))}
        {!closed && (
          <Button size="sm" variant="secondary" disabled={!online} onClick={onEdit}>
            {t("m20.setup.edit")}
          </Button>
        )}
      </div>
      {!isHead && assessment.status === "marking" && (
        <p className="text-body-sm text-text-secondary">{t("m20.steps.headOnly")}</p>
      )}
    </div>
  );
}
