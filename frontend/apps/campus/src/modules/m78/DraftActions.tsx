import { Website } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecidePageDraft, useMe } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** A person accepts an AI draft into a draft page, or dismisses it; nothing goes online here (D273). */
export function DraftActions({ row }: { readonly row: Website.PageDraftSuggestion }) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecidePageDraft();
  const [path, setPath] = useState("/");
  const may = useMe().data?.permissions.includes("m78.website.manage") ?? false;
  const isNew = row.pageId === null;
  const input = Website.PageDraftDecisionInputSchema.safeParse(
    isNew ? { decision: "accepted", path: path.trim() } : { decision: "accepted" },
  ).data;
  const send = (value: Website.PageDraftDecisionInput) =>
    action.run(() => decide.mutateAsync({ id: row.id, input: value }), "m78.action.saved");
  if (!may) return null;
  return (
    <div className="space-y-2">
      {row.decision === "pending" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m78.draft.accept")}
            title={t("m78.draft.acceptTitle")}
            description={t("m78.draft.acceptBody")}
            ready={input !== undefined}
            onOpen={() => setPath("/")}
            onConfirm={async () => input !== undefined && send(input)}
          >
            {isNew && (
              <Input
                label={t("m78.draft.path")}
                className="min-h-11"
                dir="ltr"
                maxLength={200}
                value={path}
                onChange={(event) => setPath(event.target.value)}
              />
            )}
          </ConfirmButton>
          <ConfirmButton
            action={action}
            label={t("m78.draft.dismiss")}
            title={t("m78.draft.dismissTitle")}
            description={t("m78.draft.dismissBody")}
            onConfirm={() => send({ decision: "dismissed" })}
          />
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
