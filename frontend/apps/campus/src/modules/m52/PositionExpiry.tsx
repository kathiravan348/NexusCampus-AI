import { PositionExpirySchema, type VehiclePosition } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { usePositionExpiry } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m52ErrorKey } from "./actionError";

/** How long one recorded bus position stays visible (NEX-846): the Owner asked for a setting for each event. */
export function PositionExpiry({
  position,
  time,
}: {
  readonly position: VehiclePosition;
  readonly time: string;
}) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState("");
  const save = usePositionExpiry(position.tripId);
  const input = PositionExpirySchema.safeParse({
    vehicleId: position.vehicleId,
    tripId: position.tripId,
    at: position.at,
    days: Number(days),
  });
  return (
    <Modal
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setDays("");
        save.reset();
      }}
      title={t("m52.expiry.title", { time })}
      description={t("m52.expiry.help")}
      trigger={
        <Button className="min-h-11" variant="ghost" disabled={!online}>
          {t("m52.expiry.open")}
        </Button>
      }
    >
      <div className="space-y-4">
        <Input
          type="number"
          min={1}
          max={36500}
          label={t("m52.expiry.days")}
          value={days}
          onChange={(e) => setDays(e.target.value)}
        />
        {save.isError && <p role="alert">{t(m52ErrorKey(save.error))}</p>}
        <Button
          disabled={!input.success || !online || save.isPending}
          onClick={() => {
            if (input.success) save.mutate(input.data, { onSuccess: () => setOpen(false) });
          }}
        >
          {t("common.save")}
        </Button>
      </div>
    </Modal>
  );
}
