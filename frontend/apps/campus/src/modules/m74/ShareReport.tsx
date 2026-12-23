import type { ReportDefinition } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useReportAudience, useShareReport } from "@nexus/services";
import { Checkbox } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { TimeQueryState } from "../m49/StaffPicker";

/** Shares the viewer's own report with staff roles, or makes it private again (D266). */
export function ShareReport({ report }: { readonly report: ReportDefinition }) {
  const t = useText();
  const share = useShareReport();
  return (
    <ShareButton
      sharedRoleIds={report.sharedRoleIds}
      title={t("m74.share.title")}
      description={t("m74.share.body")}
      privateKey="m74.share.private"
      onShare={(sharedRoleIds) => share.mutateAsync({ id: report.id, input: { sharedRoleIds } })}
    />
  );
}

/** Chooses the roles that something of the viewer's own is shared with. */
export function ShareButton({
  sharedRoleIds,
  title,
  description,
  privateKey,
  onShare,
}: {
  readonly sharedRoleIds: readonly string[];
  readonly title: string;
  readonly description: string;
  /** Said after it became private. */
  readonly privateKey: MessageKey;
  readonly onShare: (sharedRoleIds: string[]) => Promise<unknown>;
}) {
  const t = useText();
  const action = useOnlineAction();
  const audience = useReportAudience();
  const [chosen, setChosen] = useState(sharedRoleIds);
  const roles = audience.data?.roles;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m74.share.open")}
        confirmLabel={t("m74.edit.save")}
        title={title}
        description={description}
        ready={roles !== undefined}
        onOpen={() => setChosen(sharedRoleIds)}
        onConfirm={() =>
          action.run(() => onShare([...chosen]), chosen.length > 0 ? "m74.share.done" : privateKey)
        }
      >
        {roles ? (
          <Choices label={t("m74.share.roles")} rows={roles} chosen={chosen} onChange={setChosen} />
        ) : (
          <TimeQueryState query={audience} />
        )}
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** A list of names to tick. */
export function Choices({
  label,
  rows,
  chosen,
  onChange,
}: {
  readonly label: string;
  readonly rows: readonly { readonly id: string; readonly name: string }[];
  readonly chosen: readonly string[];
  readonly onChange: (chosen: readonly string[]) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">{label}</legend>
      <div className="max-h-48 space-y-2 overflow-y-auto p-1">
        {rows.map(({ id, name }) => (
          <Checkbox
            key={id}
            label={name}
            checked={chosen.includes(id)}
            onCheckedChange={(on) =>
              onChange(on === true ? [...chosen, id] : chosen.filter((other) => other !== id))
            }
          />
        ))}
      </div>
    </fieldset>
  );
}
