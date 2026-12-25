import { BusDutyInputSchema } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useBusDuty, useSetBusDuty } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { TimeQueryState } from "../m49/StaffPicker";
import { m52ErrorKey } from "./actionError";

export function BusDutyDialog({ id }: { readonly id: string }) {
  const online = useOnline();
  const t = useText();
  const [open, setOpen] = useState(false);
  const duty = useBusDuty(open ? id : null);
  const save = useSetBusDuty(id);
  const [phone, setPhone] = useState<string>();
  const [primary, setPrimary] = useState<string>();
  const [backup, setBackup] = useState<string>();
  const options = [
    { value: "", label: t("m52.duty.clear") },
    ...(duty.data?.candidates ?? []).map((x) => ({ value: x.id, label: x.name })),
  ];
  const takerId = primary ?? duty.data?.takerId ?? "";
  const backupId = backup ?? duty.data?.backupId ?? "";
  const change = BusDutyInputSchema.safeParse({
    dispatchPhone: (phone ?? duty.data?.dispatchPhone) || null,
    takerId: takerId || null,
    backupId: backupId || null,
  });
  return (
    <Modal
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setPhone(undefined);
        setPrimary(undefined);
        setBackup(undefined);
        save.reset();
      }}
      title={t("m52.duty.assign")}
      description={t("m52.duty.help")}
      trigger={
        <Button className="min-h-11" variant="secondary" disabled={!online}>
          {t("m52.duty.assign")}
        </Button>
      }
    >
      {open &&
        (!duty.data || duty.isError ? (
          <TimeQueryState query={duty} />
        ) : (
          <div className="space-y-4">
            <Select
              options={options}
              value={takerId}
              label={t("m52.duty.taker")}
              onChange={(e) => setPrimary(e.target.value)}
            />
            <Select
              options={options}
              value={backupId}
              label={t("m52.duty.backup")}
              onChange={(e) => setBackup(e.target.value)}
            />
            <Input
              type="tel"
              label={t("m52.crew.phone")}
              value={phone ?? duty.data?.dispatchPhone ?? ""}
              onChange={(e) => setPhone(e.target.value)}
            />
            {!change.success && <p role="alert">{t("m52.action.invalid")}</p>}
            {save.isError && <p role="alert">{t(m52ErrorKey(save.error))}</p>}
            <Button
              disabled={!change.success || !online || save.isPending}
              onClick={() => {
                if (change.success) save.mutate(change.data, { onSuccess: () => setOpen(false) });
              }}
            >
              {t("common.save")}
            </Button>
          </div>
        ))}
    </Modal>
  );
}
