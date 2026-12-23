import type { TransportTrip } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelTrip, useTapTrip, useThisDeviceId } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m52ErrorKey, useM52Permission } from "./actionError";

/** When and where the tap happened, so that it is stored once and with its own time. */
function stamp(deviceId: string | null) {
  return { at: new Date().toISOString(), clientId: globalThis.crypto.randomUUID(), deviceId };
}

function EndTripForm({
  trip,
  onClose,
  onSuccess,
}: {
  readonly trip: TransportTrip;
  readonly onClose: () => void;
  readonly onSuccess: (queued: boolean) => void;
}) {
  const t = useText();
  const deviceId = useThisDeviceId();
  const { tap, isPending } = useTapTrip();
  const [delayText, setDelayText] = useState(
    trip.delayMinutes === null ? "" : String(trip.delayMinutes),
  );
  const [delayError, setDelayError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = delayText.trim();
    let delayMinutes: number | null = null;
    if (trimmed !== "") {
      const n = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN;
      if (!Number.isInteger(n) || n < 0 || n > 600) {
        setDelayError("m52.trip.action.delayInvalid");
        return;
      }
      delayMinutes = n;
    }

    setDelayError(null);
    setSubmitError(null);
    try {
      const result = await tap(trip.id, { action: "end", delayMinutes, ...stamp(deviceId) });
      onClose();
      onSuccess(result.queued);
    } catch (err) {
      setSubmitError(m52ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        type="number"
        min={0}
        max={600}
        label={t("m52.trip.action.delayMinutes")}
        value={delayText}
        className="min-h-11"
        onChange={(e) => (setDelayText(e.target.value), setDelayError(null), setSubmitError(null))}
        {...(delayError ? { error: t(delayError) } : {})}
      />
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={isPending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={isPending}>
          {isPending ? t("m52.action.saving") : t("m52.trip.action.endConfirm")}
        </Button>
      </div>
    </form>
  );
}

/** Trip controls (`m52.transport.manage`): start and end work without a signal, cancel needs a connection (D279). */
export function TripActions({
  trip,
  onNotice,
}: {
  readonly trip: TransportTrip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const deviceId = useThisDeviceId();
  const { tap, isPending: tapping } = useTapTrip();
  const cancel = useCancelTrip();
  const busy = tapping || cancel.isPending;
  const [endOpen, setEndOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage) return null;
  if (trip.status !== "scheduled" && trip.status !== "running") return null;

  async function startTrip() {
    setError(null);
    try {
      const { queued } = await tap(trip.id, { action: "start", ...stamp(deviceId) });
      onNotice(queued ? "m52.scan.queued" : "m52.trip.action.started");
    } catch (err) {
      setError(m52ErrorKey(err, { allowOffline: true }));
    }
  }

  async function cancelTrip() {
    if (!online) return setError("m52.action.offline");
    setError(null);
    try {
      await cancel.mutateAsync({ tripId: trip.id });
      setCancelOpen(false);
      onNotice("m52.trip.action.cancelled");
    } catch (err) {
      setError(m52ErrorKey(err));
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {trip.status === "scheduled" && (
        <>
          <Button
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={busy}
            onClick={() => void startTrip()}
          >
            {t("m52.trip.action.start")}
          </Button>
          <Modal
            open={cancelOpen}
            onOpenChange={(next) => (setCancelOpen(next), setError(null))}
            trigger={
              <Button variant="danger" size="sm" className="min-h-11" disabled={!online || busy}>
                {t("m52.trip.action.cancel")}
              </Button>
            }
            title={t("m52.trip.action.cancelTitle")}
            description={t("m52.trip.action.cancelDescription")}
          >
            <div className="space-y-3">
              {!online && (
                <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>
              )}
              {error && (
                <p role="alert" className="text-body-sm text-danger-text">
                  {t(error)}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  variant="secondary"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => setCancelOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="danger"
                  className="min-h-11"
                  disabled={!online || busy}
                  onClick={() => void cancelTrip()}
                >
                  {busy ? t("m52.action.saving") : t("m52.trip.action.cancelConfirm")}
                </Button>
              </div>
            </div>
          </Modal>
        </>
      )}
      {trip.status === "running" && (
        <Modal
          open={endOpen}
          onOpenChange={setEndOpen}
          trigger={
            <Button variant="primary" size="sm" className="min-h-11" disabled={busy}>
              {t("m52.trip.action.end")}
            </Button>
          }
          title={t("m52.trip.action.endTitle")}
          description={t("m52.trip.action.endDescription")}
        >
          {endOpen && (
            <EndTripForm
              trip={trip}
              onClose={() => setEndOpen(false)}
              onSuccess={(queued) => onNotice(queued ? "m52.scan.queued" : "m52.trip.action.ended")}
            />
          )}
        </Modal>
      )}
      {error && !cancelOpen && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
