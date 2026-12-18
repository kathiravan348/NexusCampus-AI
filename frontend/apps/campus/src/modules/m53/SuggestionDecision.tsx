import {
  AllocationSuggestionDecisionInputSchema,
  type AllocationSuggestion,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideAllocationSuggestion } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m53ErrorKey, useM53Permission } from "./actionError";

type DecisionValue = "accepted" | "edited" | "rejected";

const NOTICE_BY_DECISION: Readonly<Record<DecisionValue, MessageKey>> = {
  accepted: "m53.suggestion.acceptedNotice",
  edited: "m53.suggestion.editedNotice",
  rejected: "m53.suggestion.rejectedNotice",
};

/**
 * Online-only human decision controls for a pending AI room allocation suggestion (`m53.hostel.manage`).
 * Accepting allocates nothing; decided suggestions show no controls (A-3…A-5).
 */
export function SuggestionDecision({
  suggestion,
  onNotice,
}: {
  readonly suggestion: AllocationSuggestion;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const decide = useDecideAllocationSuggestion();
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || suggestion.decision !== "pending") return null;

  async function submitDecision(decision: DecisionValue) {
    if (!online) {
      setError("m53.action.offline");
      return;
    }
    const parsed = AllocationSuggestionDecisionInputSchema.safeParse({ decision });
    if (!parsed.success) {
      setError("m53.action.invalid");
      return;
    }
    setError(null);
    try {
      await decide.mutateAsync({ suggestionId: suggestion.id, input: parsed.data });
      onNotice(NOTICE_BY_DECISION[decision]);
    } catch (err) {
      setError(m53ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("accepted")}
        >
          {t("m53.suggestion.accept")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("edited")}
        >
          {t("m53.suggestion.edit")}
        </Button>
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("rejected")}
        >
          {t("m53.suggestion.reject")}
        </Button>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m53.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
