import { IotDeviceNameInputSchema, type IotDevice } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  useGiveIotCertificate,
  useIotDeviceIdentities,
  useRemoveIotDevice,
  useRenameIotDevice,
  useRetireIotDevice,
  useWithdrawIotCertificate,
} from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";

/** Rename, certificate, remove or retire; a retired device has none. Mounted only with the manage right (D277). */
export function DeviceActions({ device }: { readonly device: IotDevice }) {
  const t = useText();
  const action = useOnlineAction();
  const rename = useRenameIotDevice();
  const give = useGiveIotCertificate();
  const withdraw = useWithdrawIotCertificate();
  const remove = useRemoveIotDevice();
  const retire = useRetireIotDevice();
  const identities = useIotDeviceIdentities();
  const [name, setName] = useState(device.name);
  const input = IotDeviceNameInputSchema.safeParse({ name }).data;
  const pending = device.status === "pending";
  const live = identities.data?.items.some(
    (row) => row.deviceId === device.id && row.revokedAt === null,
  );
  const run = (change: () => Promise<unknown>) => () => action.run(change, "m80.action.saved");
  const named = { name: device.name };
  return (
    <div className="space-y-2">
      {device.status !== "retired" && (
        <div className="flex flex-wrap gap-2">
          <ConfirmButton
            action={action}
            label={t("m80.device.rename")}
            confirmLabel={t("common.save")}
            title={t("m80.device.renameTitle", named)}
            description={t("m80.device.nameHint")}
            ready={input !== undefined}
            onOpen={() => setName(device.name)}
            onConfirm={async () =>
              input !== undefined && run(() => rename.mutateAsync({ id: device.id, input }))()
            }
          >
            <Input
              label={t("m80.device.name")}
              className="min-h-11"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </ConfirmButton>
          <ConfirmButton
            action={action}
            label={t(pending ? "m80.device.start" : "m80.certificate.renew")}
            title={t(pending ? "m80.device.startTitle" : "m80.certificate.renewTitle", named)}
            description={t(pending ? "m80.device.startBody" : "m80.certificate.renewBody")}
            onConfirm={run(() => give.mutateAsync(device.id))}
          />
          {live && (
            <ConfirmButton
              action={action}
              label={t("m80.certificate.withdraw")}
              title={t("m80.certificate.withdrawTitle", named)}
              description={t("m80.certificate.withdrawBody")}
              danger
              onConfirm={run(() => withdraw.mutateAsync(device.id))}
            />
          )}
          {pending ? (
            <ConfirmButton
              action={action}
              label={t("m80.device.remove")}
              title={t("m80.device.removeTitle", named)}
              description={t("m80.device.removeBody")}
              danger
              onConfirm={run(() => remove.mutateAsync(device.id))}
            />
          ) : (
            <ConfirmButton
              action={action}
              label={t("m80.device.retire")}
              title={t("m80.device.retireTitle", named)}
              description={t("m80.device.retireBody")}
              danger
              onConfirm={run(() => retire.mutateAsync(device.id))}
            />
          )}
        </div>
      )}
      <ActionResult action={action} />
    </div>
  );
}
