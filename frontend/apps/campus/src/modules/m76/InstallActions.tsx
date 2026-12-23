import {
  ExtensionRejectionInputSchema,
  type ExtensionInstall,
  type ExtensionVersion,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useApproveExtension,
  useInstallExtension,
  useMe,
  useRejectExtension,
  useRemoveExtension,
} from "@nexus/services";
import { Checkbox, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import {
  ActionResult,
  ConfirmButton,
  useOnlineAction,
  type OnlineAction,
} from "../../app/OnlineAction";

interface StepProps {
  readonly row: ExtensionInstall;
  readonly name: string;
  readonly action: OnlineAction;
}

/** The next steps for one request or install, each shown only to people with its right (D272). */
export function InstallActions({
  row,
  name,
  version,
}: {
  readonly row: ExtensionInstall;
  readonly name: string;
  readonly version: ExtensionVersion | undefined;
}) {
  const t = useText();
  const action = useOnlineAction();
  const install = useInstallExtension();
  const remove = useRemoveExtension();
  const held = useMe().data?.permissions ?? [];
  const mayInstall = held.includes("m76.extensions.install");
  const mayApprove = held.includes("m76.extensions.approve");
  const step = { row, name, action };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {mayApprove && row.status === "requested" && version && (
          <Approve {...step} version={version} held={held} />
        )}
        {mayInstall && row.status === "approved" && (
          <ConfirmButton
            action={action}
            label={t("m76.action.install")}
            title={t("m76.action.installTitle", { name })}
            description={t("m76.action.installBody")}
            onConfirm={() => action.run(() => install.mutateAsync(row.id), "m76.action.saved")}
          />
        )}
        {mayApprove && (row.status === "requested" || row.status === "approved") && (
          <Refuse {...step} />
        )}
        {mayInstall && row.status === "installed" && (
          <ConfirmButton
            action={action}
            label={t("m76.action.remove")}
            title={t("m76.action.removeTitle", { name })}
            description={t("m76.action.removeBody")}
            danger
            onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m76.action.saved")}
          />
        )}
      </div>
      <ActionResult action={action} />
    </div>
  );
}

/** Nothing is ticked at first; a right the approver does not hold cannot be given. */
function Approve({
  row,
  name,
  action,
  version,
  held,
}: StepProps & { readonly version: ExtensionVersion; readonly held: readonly string[] }) {
  const t = useText();
  const approve = useApproveExtension();
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <ConfirmButton
      action={action}
      label={t("m76.action.approve")}
      title={t("m76.action.approveTitle", { name })}
      description={t("m76.action.approveBody")}
      onOpen={() => setChosen([])}
      onConfirm={() =>
        action.run(
          () => approve.mutateAsync({ id: row.id, input: { grantedPermissions: chosen } }),
          "m76.action.saved",
        )
      }
    >
      {version.permissions.length === 0 ? (
        <p>{t("m76.version.noPermissions")}</p>
      ) : (
        <fieldset className="max-h-96 space-y-3 overflow-y-auto p-1">
          <legend className="font-semibold">{t("m76.action.approveRights")}</legend>
          {version.permissions.map(({ permission, reason }) => (
            <div key={permission} className="space-y-1">
              <Checkbox
                label={permission}
                disabled={!held.includes(permission)}
                checked={chosen.includes(permission)}
                onCheckedChange={(on) =>
                  setChosen(
                    on === true ? [...chosen, permission] : chosen.filter((x) => x !== permission),
                  )
                }
              />
              <p className="text-body-sm text-text-secondary">{reason}</p>
              {!held.includes(permission) && (
                <p className="text-body-sm text-text-secondary">{t("m76.action.notYours")}</p>
              )}
            </div>
          ))}
        </fieldset>
      )}
    </ConfirmButton>
  );
}

function Refuse({ row, name, action }: StepProps) {
  const t = useText();
  const reject = useRejectExtension();
  const [reason, setReason] = useState("");
  const input = ExtensionRejectionInputSchema.safeParse({ reason }).data;
  return (
    <ConfirmButton
      action={action}
      label={t("m76.action.refuse")}
      title={t("m76.action.refuseTitle", { name })}
      description={t("m76.action.refuseBody")}
      ready={input !== undefined}
      onOpen={() => setReason("")}
      onConfirm={async () =>
        input !== undefined &&
        action.run(() => reject.mutateAsync({ id: row.id, input }), "m76.action.saved")
      }
    >
      <Textarea
        label={t("m76.action.refuseReason")}
        maxLength={300}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmButton>
  );
}
