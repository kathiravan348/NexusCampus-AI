import type { EventRegistration } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCheckInAttendee, useThisDeviceId } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { m64ErrorKey, useM64Permission, useOwnStaffProfileId } from "./actionError";

/**
 * L2 offline-capable door check-in button (`m64.events.manage` or a staff viewer with `m64.registration.create`).
 * Writes go only through the `useCheckInAttendee` outbox hook with a fresh `clientId` per tap.
 * Check-ins are never undone in the UI; notices never echo names or references (V-7).
 */
export function CheckInButton({
  registration,
  onNotice,
}: {
  readonly registration: EventRegistration;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canManage = useM64Permission("m64.events.manage");
  const canRegister = useM64Permission("m64.registration.create");
  const staffProfileId = useOwnStaffProfileId();
  const deviceId = useThisDeviceId();
  const checkIn = useCheckInAttendee();
  const [error, setError] = useState<MessageKey | null>(null);

  const allowed = canManage || (canRegister && staffProfileId !== null);
  if (!allowed || registration.status !== "registered") return null;

  async function handleCheckIn() {
    if (deviceId === null) return;
    setError(null);
    try {
      const outcome = await checkIn.mutateAsync({
        registrationId: registration.id,
        input: {
          at: new Date().toISOString(),
          clientId: globalThis.crypto.randomUUID(),
          deviceId,
        },
      });
      onNotice(outcome.queued ? "m64.checkin.queued" : "m64.checkin.done");
    } catch (err) {
      setError(m64ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="min-h-11"
        disabled={deviceId === null || checkIn.isPending}
        onClick={() => void handleCheckIn()}
      >
        {checkIn.isPending ? t("m64.action.saving") : t("m64.checkin.button")}
      </Button>
      {deviceId === null && (
        <span className="text-body-sm text-text-secondary">{t("m64.checkin.deviceRequired")}</span>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
