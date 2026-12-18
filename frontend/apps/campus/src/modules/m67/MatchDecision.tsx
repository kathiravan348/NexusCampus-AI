import { JobMatchDecisionInputSchema, type JobMatch } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideJobMatch } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m67ErrorKey, useM67Permission } from "./actionError";

type DecisionValue = "shown" | "dismissed";

const NOTICE_BY_DECISION: Readonly<Record<DecisionValue, MessageKey>> = {
  shown: "m67.ai.matchShownNotice",
  dismissed: "m67.ai.matchDismissedNotice",
};

/**
 * Online-only human decision controls for a pending AI job match (`m67.match.decide`, D192 rule 7).
 * Nothing is decided without an explicit person's click; decided matches show no controls.
 */
export function MatchDecision({
  match,
  onNotice,
}: {
  readonly match: JobMatch;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canDecide = useM67Permission("m67.match.decide");
  const decide = useDecideJobMatch();
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canDecide || match.decision !== "pending") return null;

  async function submitDecision(decision: DecisionValue) {
    if (!online) {
      setError("m67.action.offline");
      return;
    }
    const parsed = JobMatchDecisionInputSchema.safeParse({ decision });
    if (!parsed.success) {
      setError("m67.action.invalid");
      return;
    }
    setError(null);
    try {
      await decide.mutateAsync({ matchId: match.id, input: parsed.data });
      onNotice(NOTICE_BY_DECISION[decision]);
    } catch (err) {
      setError(m67ErrorKey(err));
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
          onClick={() => void submitDecision("shown")}
        >
          {t("m67.ai.showToLearner")}
        </Button>
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("dismissed")}
        >
          {t("m67.ai.dismiss")}
        </Button>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m67.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
