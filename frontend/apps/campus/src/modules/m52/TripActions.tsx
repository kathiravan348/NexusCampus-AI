import { TripStatusInputSchema, type TransportTrip } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetTripStatus } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m52ErrorKey, useM52Permission } from "./actionError";

function EndTripForm({
  trip,
  onClose,
  onSuccess,
}: {
  readonly trip: TransportTrip;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const setStatus = useSetTripStatus();
  const [delayText, setDelayText] = useState(
    trip.delayMinutes === null ? "" : String(trip.delayMinutes),
  );
  const [delayError, setDelayError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m52.action.offline");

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

    const parsed = TripStatusInputSchema.safeParse({ action: "end", delayMinutes });
    if (!parsed.success) return setSubmitError("m52.action.invalid");

    setDelayError(null);
    setSubmitError(null);
    try {
      await setStatus.mutateAsync({ tripId: trip.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m52ErrorKey(err));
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
      {!online && <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={setStatus.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || setStatus.isPending}
        >
          {setStatus.isPending ? t("m52.action.saving") : t("m52.trip.action.endConfirm")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only trip status controls (`m52.transport.manage`): Start / Cancel on scheduled, End on running. */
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
  const setStatus = useSetTripStatus();
  const [endOpen, setEndOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage) return null;
  if (trip.status !== "scheduled" && trip.status !== "running") return null;

  async function startTrip() {
    if (!online) return setError("m52.action.offline");
    setError(null);
    try {
      await setStatus.mutateAsync({ tripId: trip.id, input: { action: "start" } });
      onNotice("m52.trip.action.started");
    } catch (err) {
      setError(m52ErrorKey(err));
    }
  }

  async function cancelTrip() {
    if (!online) return setError("m52.action.offline");
    setError(null);
    try {
      await setStatus.mutateAsync({ tripId: trip.id, input: { action: "cancel" } });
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
            disabled={!online || setStatus.isPending}
            onClick={() => void startTrip()}
          >
            {t("m52.trip.action.start")}
          </Button>
          <Modal
            open={cancelOpen}
            onOpenChange={(next) => (setCancelOpen(next), setError(null))}
            trigger={
              <Button
                variant="danger"
                size="sm"
                className="min-h-11"
                disabled={!online || setStatus.isPending}
              >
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
                  disabled={setStatus.isPending}
                  onClick={() => setCancelOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  variant="danger"
                  className="min-h-11"
                  disabled={!online || setStatus.isPending}
                  onClick={() => void cancelTrip()}
                >
                  {setStatus.isPending
                    ? t("m52.action.saving")
                    : t("m52.trip.action.cancelConfirm")}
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
            <Button
              variant="primary"
              size="sm"
              className="min-h-11"
              disabled={!online || setStatus.isPending}
            >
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
              onSuccess={() => onNotice("m52.trip.action.ended")}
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
