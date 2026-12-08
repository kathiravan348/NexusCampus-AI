import type { AppraisalAiDecisionInput, AppraisalAiSuggestion } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideAppraisalAiSuggestion } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useM50Action, useM50Permission, type AppraisalNotice } from "./actionError";

export function AiSuggestionDecision({
  suggestion,
  onNotice,
}: {
  readonly suggestion: AppraisalAiSuggestion;
  readonly onNotice: AppraisalNotice;
}) {
  const t = useText();
  const manager = useM50Permission("m50.appraisal.manage");
  const decide = useDecideAppraisalAiSuggestion();
  const action = useM50Action(onNotice);
  const feedback = action.online ? action.error : "m50.action.offline";
  if (!manager || suggestion.decision !== "pending") return null;

  async function submit(decision: AppraisalAiDecisionInput["decision"]) {
    await action.run(
      () => decide.mutateAsync({ suggestionId: suggestion.id, input: { decision } }),
      decision === "accepted" ? "m50.aiAction.accepted" : "m50.aiAction.rejected",
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!action.online || decide.isPending}
          onClick={() => void submit("accepted")}
        >
          {t("m50.aiAction.accept")}
        </Button>
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!action.online || decide.isPending}
          onClick={() => void submit("rejected")}
        >
          {t("m50.aiAction.reject")}
        </Button>
      </div>
      {feedback && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(feedback)}
        </p>
      )}
    </div>
  );
}
