import type { RouteSuggestion, RouteSuggestionDecisionInput } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideRouteSuggestion } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m52ErrorKey, useM52Permission } from "./actionError";

/** Online-only human decision controls on a `pending` AI route suggestion (`m52.transport.manage`). */
export function SuggestionDecision({
  suggestion,
  onNotice,
}: {
  readonly suggestion: RouteSuggestion;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const decide = useDecideRouteSuggestion();
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || suggestion.decision !== "pending") return null;

  async function run(decision: RouteSuggestionDecisionInput["decision"], okKey: MessageKey) {
    if (!online) return setError("m52.action.offline");
    setError(null);
    try {
      await decide.mutateAsync({ suggestionId: suggestion.id, input: { decision } });
      onNotice(okKey);
    } catch (err) {
      setError(m52ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void run("accepted", "m52.suggestion.action.accepted")}
        >
          {t("m52.suggestion.action.accept")}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void run("edited", "m52.suggestion.action.edited")}
        >
          {t("m52.suggestion.action.edit")}
        </Button>
        <Button
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void run("rejected", "m52.suggestion.action.rejected")}
        >
          {t("m52.suggestion.action.reject")}
        </Button>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
