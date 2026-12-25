import type {
  JourneyCheckpoint,
  JourneyMarkStatus,
  JourneyPersonState,
  TripStayNight,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordJourneyMark, useThisDeviceId, useTripJourney } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useState } from "react";
import { m66ErrorKey } from "./actionError";
import { usePendingJourneyWrites, withPendingJourney } from "./journeyPending";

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
  const [error, setError] = useState<MessageKey | null>(null);

  if (!journey.data) return null;
  const { view } = withPendingJourney(journey.data, pending);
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
      <h5 className="font-medium text-text-primary">{t("m66.stays.checkHeading")}</h5>
      {!night.canCheck && (
        <p className="text-caption text-text-secondary">{t("m66.stays.noCheckRights")}</p>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <div className="grid gap-3 md:grid-cols-2">
        {stayCps.map((cp) => {
          const personMap = new Map(cp.people.map((p) => [`${p.kind}:${p.refId}`, p]));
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
              </div>
              <ul className="space-y-2">
                {night.rooms.map((room) => (
                  <li
                    key={room.roomId}
                    className="space-y-1 rounded border border-border-default p-2"
                  >
                    <p className="text-caption font-medium text-text-secondary">
                      {room.stayPlace} · {room.label}
                    </p>
                    <ul className="space-y-1">
                      {room.occupants.map((occ) => {
                        const state = personMap.get(`${occ.personKind}:${occ.personRefId}`);
                        if (!state) return null;
                        return (
                          <li
                            key={`${occ.personKind}:${occ.personRefId}`}
                            className="flex flex-wrap items-center justify-between gap-2 text-body-sm"
                          >
                            <span className="text-text-primary">{state.name}</span>
                            <div className="flex items-center gap-1.5">
                              <Badge
                                tone={
                                  state.status === "present"
                                    ? "success"
                                    : state.status === "missing"
                                      ? "danger"
                                      : "neutral"
                                }
                              >
                                {t(`m66.journey.status.${state.status}`)}
                              </Badge>
                              {canMark && (
                                <>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => void markPerson(cp, state, "present")}
                                  >
                                    {t("m66.journey.markPresent")}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => void markPerson(cp, state, "missing")}
                                  >
                                    {t("m66.journey.markMissing")}
                                  </Button>
                                </>
                              )}
                            </div>
                          </li>
                        );
                      })}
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
