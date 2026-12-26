import {
  TripLifecycleInputSchema,
  TripSafetyCodeSchema,
  type Trip,
  type TripLifecycleInput,
  type TripSafetyCode,
  type TripStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useSetExcursionStatus } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey, useM66Permission } from "./actionError";

type StepAction = Exclude<TripLifecycleInput["action"], "cancel">;

const NEXT_STEP: Readonly<Partial<Record<TripStatus, { action: StepAction; label: MessageKey }>>> =
  {
    planning: { action: "open_consent", label: "m66.status.openConsent" },
    open_for_consent: { action: "confirm", label: "m66.status.confirm" },
    confirmed: { action: "start", label: "m66.status.start" },
    running: { action: "complete", label: "m66.status.complete" },
  };

/** The open safety items the server names in a refused confirm or start; its own message text is never shown. */
function openSafetyItems(error: unknown): TripSafetyCode[] {
  if (!(error instanceof ApiRequestError) || error.status !== 409) return [];
  return (error.error.details ?? []).flatMap(({ path }) => {
    const code = TripSafetyCodeSchema.safeParse(path);
    return code.success ? [code.data] : [];
  });
}

/**
 * Online-only trip lifecycle transitions (`m66.trips.manage`).
 * Shows only the next valid step plus cancel (with confirmation modal).
 */
export function TripStatusActions({
  trip,
  onNotice,
}: {
  readonly trip: Trip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const setStatus = useSetExcursionStatus();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  const [blockedBy, setBlockedBy] = useState<readonly TripSafetyCode[]>([]);

  const next = NEXT_STEP[trip.status];
  if (!canManage || !next) return null;

  async function runAction(action: TripLifecycleInput["action"]) {
    if (!online) {
      setError("m66.action.offline");
      return;
    }
    const parsed = TripLifecycleInputSchema.safeParse({ action });
    if (!parsed.success) {
      setError("m66.action.invalid");
      return;
    }
    setError(null);
    setBlockedBy([]);
    try {
      await setStatus.mutateAsync({ tripId: trip.id, input: parsed.data });
      if (action === "cancel") setConfirmCancel(false);
      onNotice("m66.status.updated");
    } catch (err) {
      const open = openSafetyItems(err);
      setBlockedBy(open);
      if (open.length > 0) return setError("m66.readiness.blocked");
      setError(
        m66ErrorKey(
          err,
          action === "open_consent"
            ? { conflictKey: "m66.status.openConsentConflict" }
            : action === "start"
              ? { conflictKey: "m66.status.startConflict" }
              : undefined,
        ),
      );
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || setStatus.isPending}
          onClick={() => void runAction(next.action)}
        >
          {t(next.label)}
        </Button>
        <Modal
          open={confirmCancel}
          onOpenChange={setConfirmCancel}
          trigger={
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="min-h-11"
              disabled={!online || setStatus.isPending}
            >
              {t("m66.status.cancel")}
            </Button>
          }
          title={t("m66.status.cancelTitle")}
        >
          <div className="space-y-4">
            <p className="text-body-sm text-text-secondary">{t("m66.status.cancelBody")}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                disabled={setStatus.isPending}
                onClick={() => setConfirmCancel(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="danger"
                className="min-h-11"
                disabled={!online || setStatus.isPending}
                onClick={() => void runAction("cancel")}
              >
                {setStatus.isPending ? t("m66.action.saving") : t("m66.status.cancelConfirm")}
              </Button>
            </div>
          </div>
        </Modal>
        {!online && <p className="text-body-sm text-text-secondary">{t("m66.action.offline")}</p>}
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {blockedBy.length > 0 && (
        <ul aria-label={t("m66.readiness.safety")} className="list-disc ps-5 text-body-sm">
          {blockedBy.map((code) => (
            <li key={code}>{t(`m66.readiness.item.${camel(code)}`)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
