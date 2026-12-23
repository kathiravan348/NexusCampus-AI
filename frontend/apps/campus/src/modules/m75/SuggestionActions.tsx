import type { MappingDecisionInput, MappingSuggestion } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideMappingSuggestion } from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** A person accepts or dismisses a suggested match, once (D216 rule 2, D271). */
export function SuggestionActions({ row }: { readonly row: MappingSuggestion }) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecideMappingSuggestion();
  const as = (decision: MappingDecisionInput["decision"]) => () =>
    action.run(() => decide.mutateAsync({ id: row.id, input: { decision } }), "m75.action.saved");
  return (
    <div className="space-y-2">
      {row.decision === "pending" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m75.suggestion.accept")}
            title={t("m75.suggestion.acceptTitle")}
            description={t("m75.suggestion.acceptBody")}
            onConfirm={as("accepted")}
          />
          <ConfirmButton
            action={action}
            label={t("m75.suggestion.dismiss")}
            title={t("m75.suggestion.dismissTitle")}
            description={t("m75.suggestion.dismissBody")}
            onConfirm={as("dismissed")}
          />
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
