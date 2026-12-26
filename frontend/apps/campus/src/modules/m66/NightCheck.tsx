import type {
  JourneyCheckpoint,
  JourneyMarkStatus,
  JourneyPersonState,
  TripStayNight,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useRecordJourneyMark,
  useThisDeviceId,
  useTripJourney,
  useTripJourneyExceptions,
} from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey } from "./actionError";
import { JourneyClearanceDialog } from "./JourneyClearanceDialog";
import { personKey, usePendingJourneyWrites, withPendingJourney } from "./journeyPending";

const STATUS_TONE = { present: "success", missing: "danger", unmarked: "neutral" } as const;

/**
 * Night and morning room-by-room check panel (NEX-833).
 * Reuses NEX-831 offline journey marks and checkpoints — never a second roll call.
 */
export function NightCheck({
  tripId,
  night,
  onNotice,
}: {
  readonly tripId: string;
  readonly night: TripStayNight;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const deviceId = useThisDeviceId();
  const journey = useTripJourney(tripId);
  const pending = usePendingJourneyWrites(tripId);
  const recordMark = useRecordJourneyMark();
  const online = useOnline();
  const [showReasons, setShowReasons] = useState(false);
  // Sealed reasons: every read is audited, so they load only when asked for.
  const exceptions = useTripJourneyExceptions(tripId, showReasons && online);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!journey.data) return null;
  const { view, waiting } = withPendingJourney(journey.data, pending);
  const stayCps = [night.nightCheck, night.morningCheck]
    .map((sum) => (sum ? view.checkpoints.find((c) => c.id === sum.checkpointId) : undefined))
    .filter((c): c is JourneyCheckpoint => c !== undefined);

  if (stayCps.length === 0) return null;
  const canMark =
    night.canCheck &&
    (view.tripStatus === "confirmed" || view.tripStatus === "running") &&
    deviceId !== null;

  async function markPerson(
    cp: JourneyCheckpoint,
    person: JourneyPersonState,
    status: JourneyMarkStatus,
  ) {
    if (!deviceId) return;
    setError(null);
    try {
      const outcome = await recordMark.mutateAsync({
        tripId: view.tripId,
        tripVersion: view.tripVersion,
        checkpointId: cp.id,
        personKind: person.kind,
        personRefId: person.refId,
        status,
        recordedAt: new Date().toISOString(),
        clientId: globalThis.crypto.randomUUID(),
        deviceId,
      });
      onNotice(outcome.queued ? "m66.journey.markQueued" : "m66.journey.markSaved");
    } catch (err) {
      setError(m66ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="font-medium text-text-primary">{t("m66.stays.checkHeading")}</h5>
        {stayCps.some((cp) => cp.clearance?.hasReason) && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online}
            onClick={() => setShowReasons((prev) => !prev)}
          >
            {t(showReasons ? "m66.journey.hideReasons" : "m66.journey.showReasons")}
          </Button>
        )}
      </div>
      {!night.canCheck && (
        <p className="text-body-sm text-text-secondary">{t("m66.stays.noCheckRights")}</p>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {stayCps.map((cp) => {
          const reason = exceptions.data?.items.find(
            (item) => item.clearanceId === cp.clearance?.id,
          )?.reason;
          const personMap = new Map(cp.people.map((p) => [`${p.kind}:${p.refId}`, p]));
          const placed = new Set(
            night.rooms.flatMap((r) => r.occupants.map((o) => `${o.personKind}:${o.personRefId}`)),
          );
          // Everyone on the trip is counted, so people without a room are listed too.
          const places = [
            ...night.rooms.map((room) => ({
              id: room.roomId,
              label: `${room.stayPlace} · ${room.label}`,
              people: room.occupants.flatMap(
                (o) => personMap.get(`${o.personKind}:${o.personRefId}`) ?? [],
              ),
            })),
            {
              id: "none",
              label: t("m66.stays.noRoom"),
              people: cp.people.filter((p) => !placed.has(`${p.kind}:${p.refId}`)),
            },
          ].filter((place) => place.people.length > 0);
          return (
            <div key={cp.id} className="space-y-2 rounded-md border border-border-default p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-text-primary">
                  {t(
                    cp.kind === "night_check"
                      ? "m66.journey.kind.nightCheck"
                      : "m66.journey.kind.morningCheck",
                  )}
                </span>
                <Badge tone={cp.missingCount > 0 ? "warning" : "success"}>
                  {t("m66.stays.checkSummary", {
                    confirmed: cp.confirmedCount,
                    expected: cp.expectedCount,
                    missing: cp.missingCount,
                  })}
                </Badge>
                <Badge tone={cp.cleared ? "success" : "neutral"}>
                  {t(cp.cleared ? "m66.stays.cleared" : "m66.journey.notCleared")}
                </Badge>
                {waiting.has(cp.id) && <Badge tone="info">{t("common.pending")}</Badge>}
                {canMark && (
                  <JourneyClearanceDialog view={view} checkpoint={cp} onNotice={onNotice} />
                )}
              </div>
              {showReasons && cp.clearance?.hasReason && (
                <p className="text-body-sm text-text-secondary">
                  {reason
                    ? t("m66.journey.reasonLabel", { reason })
                    : t("m66.journey.reasonUnavailable")}
                </p>
              )}
              <ul className="space-y-2">
                {places.map((place) => (
                  <li key={place.id} className="space-y-1 rounded border border-border-default p-2">
                    <p className="text-body-sm font-medium text-text-secondary">{place.label}</p>
                    <ul className="space-y-1">
                      {place.people.map((state) => (
                        <li
                          key={`${state.kind}:${state.refId}`}
                          className="flex flex-wrap items-center justify-between gap-2 text-body-sm"
                        >
                          <span className="text-text-primary">{state.name}</span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge tone={STATUS_TONE[state.status]}>
                              {t(`m66.journey.status.${state.status}`)}
                            </Badge>
                            {waiting.has(personKey(cp.id, state.kind, state.refId)) && (
                              <Badge tone="info">{t("common.pending")}</Badge>
                            )}
                            {canMark &&
                              (["present", "missing"] as const).map((status) => (
                                <Button
                                  key={status}
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  className="min-h-11"
                                  disabled={recordMark.isPending}
                                  onClick={() => void markPerson(cp, state, status)}
                                >
                                  {t(
                                    status === "present"
                                      ? "m66.journey.markPresent"
                                      : "m66.journey.markMissing",
                                  )}
                                </Button>
                              ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}
