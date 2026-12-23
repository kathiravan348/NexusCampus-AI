import {
  IntegrationConnectionInputSchema,
  IntegrationKindSchema,
  type IntegrationConnection,
  type IntegrationConnectionInput,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useAddConnection,
  useDisconnectConnection,
  useMe,
  useRemoveConnection,
} from "@nexus/services";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { KIND_KEY } from "./shared";

const EMPTY: IntegrationConnectionInput = { kind: "lti", name: "" };
const useMayManage = () => useMe().data?.permissions.includes("m75.integrations.manage") ?? false;

/** Adds a service, unfinished until its connector signs in (D271). */
export function NewConnection() {
  const t = useText();
  const action = useOnlineAction();
  const add = useAddConnection();
  const [form, setForm] = useState(EMPTY);
  const input = IntegrationConnectionInputSchema.safeParse(form).data;
  if (!useMayManage()) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m75.connection.new")}
        title={t("m75.connection.new")}
        description={t("m75.connection.newBody")}
        ready={input !== undefined}
        onOpen={() => setForm(EMPTY)}
        onConfirm={async () =>
          input !== undefined && action.run(() => add.mutateAsync(input), "m75.action.saved")
        }
      >
        <div className="space-y-3">
          <Select
            label={t("m75.connection.kind")}
            options={IntegrationKindSchema.options.map((value) => ({
              value,
              label: t(KIND_KEY[value]),
            }))}
            value={form.kind}
            onChange={(event) =>
              setForm({ ...form, kind: IntegrationKindSchema.parse(event.target.value) })
            }
          />
          <Input
            label={t("m75.connection.name")}
            className="min-h-11"
            maxLength={200}
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
    </div>
  );
}

/** Disconnects a connected service; removes one that is unfinished or disconnected. */
export function ConnectionActions({ row }: { readonly row: IntegrationConnection }) {
  const t = useText();
  const action = useOnlineAction();
  const disconnect = useDisconnectConnection();
  const remove = useRemoveConnection();
  if (!useMayManage()) return null;
  return (
    <div className="space-y-2">
      {row.status === "connected" || row.status === "error" ? (
        <ConfirmButton
          action={action}
          label={t("m75.connection.disconnect")}
          title={t("m75.connection.disconnectTitle", { name: row.name })}
          description={t("m75.connection.disconnectBody")}
          danger
          onConfirm={() => action.run(() => disconnect.mutateAsync(row.id), "m75.action.saved")}
        />
      ) : (
        <ConfirmButton
          action={action}
          label={t("m75.connection.remove")}
          title={t("m75.connection.removeTitle", { name: row.name })}
          description={t("m75.connection.removeBody")}
          danger
          onConfirm={() => action.run(() => remove.mutateAsync(row.id), "m75.action.saved")}
        />
      )}
      <ActionResult action={action} />
    </div>
  );
}
