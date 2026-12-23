import type { IotEnergySuggestion } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideEnergyIdea } from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** A person's answer to an AI idea; it changes no device (D216 rule 2, D277). */
export function DecideIdea({ row }: { readonly row: IotEnergySuggestion }) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecideEnergyIdea();
  const answer = (decision: "accepted" | "dismissed") => () =>
    action.run(() => decide.mutateAsync({ id: row.id, input: { decision } }), "m80.action.saved");
  return (
    <div className="space-y-2">
      {row.decision === "pending" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m80.idea.accept")}
            title={t("m80.idea.acceptTitle")}
            description={t("m80.idea.acceptBody")}
            onConfirm={answer("accepted")}
          />
          <ConfirmButton
            action={action}
            label={t("m80.idea.dismiss")}
            title={t("m80.idea.dismissTitle")}
            description={t("m80.idea.dismissBody")}
            onConfirm={answer("dismissed")}
          />
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
