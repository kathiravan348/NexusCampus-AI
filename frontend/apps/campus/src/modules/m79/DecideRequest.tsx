import type { EdgeEnrolment } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useDecideEdgeEnrolment, useMe } from "@nexus/services";
import { Textarea } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Lets a server in or turns it down. The server refuses the person who asked for the code (D276). */
export function DecideRequest({
  row,
  name,
  open,
}: {
  readonly row: EdgeEnrolment;
  readonly name: string;
  /** The request waits and its code still works. */
  readonly open: boolean;
}) {
  const t = useText();
  const action = useOnlineAction();
  const decide = useDecideEdgeEnrolment();
  const [reason, setReason] = useState("");
  const may = useMe().data?.permissions.includes("m79.enrolment.decide") ?? false;
  if (!may) return null;
  return (
    <div className="space-y-2">
      {open && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m79.decide.letIn")}
            title={t("m79.decide.letInTitle", { name })}
            description={t("m79.decide.letInBody", { hint: row.codeHint })}
            onConfirm={() =>
              action.run(
                () => decide.mutateAsync({ id: row.id, input: { decision: "approve" } }),
                "m79.action.saved",
              )
            }
          />
          <ConfirmButton
            action={action}
            label={t("m79.decide.turnDown")}
            title={t("m79.decide.turnDownTitle", { name })}
            description={t("m79.decide.turnDownBody")}
            danger
            ready={reason.trim() !== ""}
            onOpen={() => setReason("")}
            onConfirm={() =>
              action.run(
                () => decide.mutateAsync({ id: row.id, input: { decision: "reject", reason } }),
                "m79.action.saved",
              )
            }
          >
            <Textarea
              label={t("m79.decide.reason")}
              rows={3}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </ConfirmButton>
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
