import type { ExamCheck, ExamPaper, ExamProblem } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRemoveExamPaper } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useState } from "react";
import { FormAlert, refusedPath } from "../m15/structureForm";

const PROBLEMS: Record<ExamProblem, MessageKey> = {
  rooms: "m21.check.rooms",
  seats: "m21.check.seats",
  roomClash: "m21.check.roomClash",
  learnerClash: "m21.check.learnerClash",
};

export interface PaperActionsProps {
  readonly paper: ExamPaper;
  readonly name: string;
  readonly check: ExamCheck["papers"][number] | undefined;
  /** Papers change only while the exam is planned. */
  readonly planned: boolean;
  readonly online: boolean;
  readonly onEdit: () => void;
}

/** What is missing for one paper, and its edit and remove buttons (NEX-812). */
export function PaperActions({ paper, name, check, planned, online, onEdit }: PaperActionsProps) {
  const t = useText();
  const remove = useRemoveExamPaper();
  const [asking, setAsking] = useState(false);
  const time = check?.lateEnd;

  return (
    <div className="space-y-2 pt-1">
      {check?.problems.length === 0 && <Badge tone="success">{t("m21.check.ready")}</Badge>}
      {check !== undefined && check.problems.length > 0 && (
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-danger-text">
          {check.problems.map((problem) => (
            <li key={problem}>{t(PROBLEMS[problem])}</li>
          ))}
        </ul>
      )}
      {time && <p className="text-body-sm">{t("m21.check.lateEnd", { time })}</p>}
      {remove.isError && (
        <FormAlert
          messageKey={
            refusedPath(remove.error)?.path === "revaluation"
              ? "m21.setup.hasRequests"
              : "m15.write.saveFailed"
          }
        />
      )}
      {planned && !asking && (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={!online}
            aria-label={t("m15.write.editNamed", { name })}
            onClick={onEdit}
          >
            {t("common.edit")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!online}
            aria-label={t("m21.setup.removeNamed", { name })}
            onClick={() => setAsking(true)}
          >
            {t("m21.setup.remove")}
          </Button>
        </div>
      )}
      {planned && asking && (
        <div className="space-y-2" role="group" aria-label={t("m21.setup.removeNamed", { name })}>
          <p>{t("m21.setup.removeAsk")}</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setAsking(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              disabled={!online}
              loading={remove.isPending}
              onClick={() => remove.mutate(paper.id)}
            >
              {t("m21.setup.remove")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
