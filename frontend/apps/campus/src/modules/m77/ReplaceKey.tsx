import type { MobileAppSigningKeyRef } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMe, useReplaceSigningKey } from "@nexus/services";
import { Checkbox } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Replaces the key in use; the new key is made and kept in OpenBao and never comes here (D275). */
export function ReplaceKey({ row }: { readonly row: MobileAppSigningKeyRef }) {
  const t = useText();
  const action = useOnlineAction();
  const replace = useReplaceSigningKey();
  const [leaked, setLeaked] = useState(false);
  const may = useMe().data?.permissions.includes("m77.releases.submit") ?? false;
  if (!may) return null;
  return (
    <div className="space-y-2">
      {row.status === "active" && (
        <ConfirmButton
          action={action}
          label={t("m77.key.replace")}
          title={t("m77.key.replaceTitle")}
          description={t("m77.key.replaceBody")}
          danger
          onOpen={() => setLeaked(false)}
          onConfirm={() =>
            action.run(
              () => replace.mutateAsync({ id: row.id, input: { leaked } }),
              "m77.key.replaced",
            )
          }
        >
          <Checkbox
            label={t("m77.key.leaked")}
            checked={leaked}
            onCheckedChange={(on) => setLeaked(on === true)}
          />
        </ConfirmButton>
      )}
      <ActionResult action={action} />
    </div>
  );
}
