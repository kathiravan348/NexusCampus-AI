import { ReportDraftDecisionInputSchema, type NlReportDraft } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideReportDraft } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** A person saves an AI draft as their own private report, or turns it down (D262). Nothing is run. */
export function DraftDecision({ row }: { readonly row: NlReportDraft }) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecideReportDraft();
  const [name, setName] = useState("");
  const input = ReportDraftDecisionInputSchema.safeParse({ decision: "accepted", name });
  return (
    <div className="space-y-2">
      {row.decision === "pending" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m74.draft.save")}
            title={t("m74.draft.saveTitle")}
            description={t("m74.draft.saveBody")}
            ready={input.success}
            onOpen={() => setName(row.question.slice(0, 200))}
            onConfirm={async () =>
              input.success &&
              action.run(
                () => decide.mutateAsync({ id: row.id, input: input.data }),
                "m74.draft.saved",
              )
            }
          >
            <Input
              label={t("m74.draft.name")}
              className="min-h-11"
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </ConfirmButton>
          <ConfirmButton
            action={action}
            label={t("m74.draft.reject")}
            title={t("m74.draft.rejectTitle")}
            description={t("m74.draft.rejectBody")}
            onConfirm={() =>
              action.run(
                () => decide.mutateAsync({ id: row.id, input: { decision: "rejected" } }),
                "m74.draft.rejected",
              )
            }
          />
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
