import type { EdgeSyncConflict } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useResolveEdgeConflict } from "@nexus/services";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Keeps one side of a conflict; a safety or append-only record can only keep the central one (D276). */
export function SettleConflict({ row }: { readonly row: EdgeSyncConflict }) {
  const t = useText();
  const action = useOnlineAction();
  const resolve = useResolveEdgeConflict();
  const keep = (resolution: "keep_server" | "keep_client") => () =>
    action.run(
      () => resolve.mutateAsync({ id: row.id, input: { resolution } }),
      "m79.action.saved",
    );
  return (
    <div className="space-y-2">
      {row.status === "open" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m79.settle.central")}
            title={t("m79.settle.centralTitle")}
            description={t("m79.settle.centralBody")}
            onConfirm={keep("keep_server")}
          />
          {!row.safetyRecord && row.mergeRule !== "append-only" && (
            <ConfirmButton
              action={action}
              label={t("m79.settle.node")}
              title={t("m79.settle.nodeTitle")}
              description={t("m79.settle.nodeBody")}
              danger
              onConfirm={keep("keep_client")}
            />
          )}
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
