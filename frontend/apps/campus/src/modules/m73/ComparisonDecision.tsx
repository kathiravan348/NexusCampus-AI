import type { ComparisonSuggestion } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideComparison } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";

/** A person answers the AI's comparison; it changes no figure and no setting (D216 rule 2). */
export function ComparisonDecision({ row }: { readonly row: ComparisonSuggestion }) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecideComparison();
  const answer = (decision: "accepted" | "dismissed") =>
    void action.run(
      () => decide.mutateAsync({ id: row.id, input: { decision } }),
      "m73.comparison.saved",
    );
  return (
    <div className="space-y-2">
      {row.decision === "pending" && (
        <>
          <p className="text-body-sm text-text-secondary">{t("m73.comparison.note")}</p>
          <div className="flex flex-wrap gap-2">
            {(["accepted", "dismissed"] as const).map((decision) => (
              <Button
                key={decision}
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={action.disabled}
                onClick={() => answer(decision)}
              >
                {t(decision === "accepted" ? "m73.comparison.accept" : "m73.comparison.dismiss")}
              </Button>
            ))}
          </div>
        </>
      )}
      <ActionResult action={action} />
    </div>
  );
}
