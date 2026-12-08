import { GovernanceAiSummaryDecisionInputSchema, type GovernanceMinutes } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useApproveGovernanceMinutes,
  useDecideGovernanceAiSummary,
  useGovernanceMinutesAiSummaries,
} from "@nexus/services";
import { Badge, Button, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent, type RefObject } from "react";
import { useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM90Action, useM90Dialog } from "./actionError";

type Dialog = { kind: "approve" } | { kind: "edit"; summaryId: string };

export function MinutesActions({
  minutes,
  online,
  focusTarget,
}: {
  readonly minutes: GovernanceMinutes;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const date = useCalendarDate();
  const summaries = useGovernanceMinutesAiSummaries(minutes.id);
  const approve = useApproveGovernanceMinutes();
  const decide = useDecideGovernanceAiSummary();
  const action = useM90Action(true, online);
  const { dialog, open, close } = useM90Dialog<Dialog>(action, focusTarget);
  const [invalidSummary, setInvalidSummary] = useState(false);
  const disabled = !online || action.busy;
  const offlineHint = online ? undefined : "m90-offline";

  async function decideSummary(
    summaryId: string,
    decision: "accepted" | "edited" | "rejected",
    editedSummary: string | null,
  ) {
    if (
      !summaries.data?.items.some(
        (summary) => summary.id === summaryId && summary.decision === "pending",
      )
    ) {
      return false;
    }
    const parsed = GovernanceAiSummaryDecisionInputSchema.safeParse({ decision, editedSummary });
    if (!parsed.success) {
      setInvalidSummary(true);
      return false;
    }
    return action.run(async () => {
      await decide.mutateAsync({ summaryId, input: parsed.data });
      return "m90.minutes.decisionSaved";
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dialog?.kind === "edit") {
      const input = new FormData(event.currentTarget).get("summary");
      if (await decideSummary(dialog.summaryId, "edited", String(input ?? ""))) close();
    } else if (dialog?.kind === "approve" && minutes.status === "draft") {
      const saved = await action.run(async () => {
        await approve.mutateAsync({ minutesId: minutes.id });
        return "m90.minutes.approved";
      });
      if (saved) close();
    }
  }

  return (
    <div className="space-y-3">
      {minutes.status === "draft" && (
        <Button
          className="min-h-11"
          disabled={disabled}
          aria-describedby={offlineHint}
          onClick={(event) => open({ kind: "approve" }, event.currentTarget)}
        >
          {t("m90.minutes.approve")}
        </Button>
      )}
      {!summaries.data && <TimeQueryState query={summaries} />}
      {summaries.data?.items.map((summary) => (
        <div key={summary.id} className="space-y-2 rounded-lg border border-border-default p-3">
          <p className="font-semibold">{t("m90.minutes.aiLabel")}</p>
          <Badge>{t(`m90.minutes.decision.${summary.decision}`)}</Badge>
          <p className="whitespace-pre-wrap">{summary.summary}</p>
          {summary.actionItems.length > 0 && (
            <ul className="list-disc space-y-1 ps-5" aria-label={t("m90.minutes.actionItems")}>
              {summary.actionItems.map((item, index) => (
                <li key={index}>
                  {item.text}
                  {item.dueOn && <p>{t("m90.minutes.actionDue", { date: date(item.dueOn) })}</p>}
                </li>
              ))}
            </ul>
          )}
          {summary.decision === "pending" && (
            <div className="flex flex-wrap gap-2">
              {(["accepted", "edited", "rejected"] as const).map((decision) => (
                <Button
                  key={decision}
                  variant={decision === "accepted" ? "primary" : "secondary"}
                  className="min-h-11"
                  disabled={disabled}
                  aria-describedby={offlineHint}
                  onClick={(event) => {
                    if (decision === "edited") {
                      setInvalidSummary(false);
                      open({ kind: "edit", summaryId: summary.id }, event.currentTarget);
                    } else {
                      void decideSummary(summary.id, decision, null).then((saved) => {
                        if (saved) focusTarget.current?.focus();
                      });
                    }
                  }}
                >
                  {t(`m90.minutes.choose.${decision}`)}
                </Button>
              ))}
            </div>
          )}
        </div>
      ))}
      <Modal
        open={dialog !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) close(true);
        }}
        title={t(dialog?.kind === "edit" ? "m90.minutes.editTitle" : "m90.minutes.approve")}
        description={dialog?.kind === "approve" ? t("m90.minutes.approveDescription") : undefined}
      >
        <form className="space-y-3" noValidate onSubmit={(event) => void submit(event)}>
          {dialog?.kind === "edit" && (
            <Textarea
              name="summary"
              label={t("m90.minutes.summary")}
              required
              maxLength={2000}
              disabled={disabled}
              error={invalidSummary ? t("m90.minutes.summaryInvalid") : undefined}
              onChange={() => setInvalidSummary(false)}
            />
          )}
          {dialog && action.error && <p role="alert">{t(action.error)}</p>}
          {!online && <p>{t("m90.action.offline")}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={action.busy}
              onClick={() => close(true)}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" className="min-h-11" disabled={disabled}>
              {t(dialog?.kind === "edit" ? "common.save" : "m90.action.confirm")}
            </Button>
          </div>
        </form>
      </Modal>
      {!dialog && action.error && <p role="alert">{t(action.error)}</p>}
      <p role="status" className="empty:sr-only">
        {action.status && t(action.status)}
      </p>
    </div>
  );
}
