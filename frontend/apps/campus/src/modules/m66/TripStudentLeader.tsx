import type { StudentLeaderEvent } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useProposeStudentLeaderMark, useStudentBusList } from "@nexus/services";
import { Badge, Button, Select } from "@nexus/ui-core";
import { useState } from "react";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey } from "./actionError";

/**
 * Student bus leader view (M66, NEX-832, D311): shows ONLY rider names and boarded/got_off events
 * for the assigned bus. Provisional marks never change official counts until bus staff confirm.
 */
export function TripStudentLeader({
  tripId,
  busId,
  onNotice,
}: {
  readonly tripId: string;
  readonly busId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const list = useStudentBusList(tripId, busId);
  const propose = useProposeStudentLeaderMark();
  const [checkpointId, setCheckpointId] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  if (list.isError || !list.data) return null;
  const view = list.data;
  const checkpoint =
    view.checkpoints.find((c) => c.id === checkpointId) ?? view.checkpoints[0] ?? null;
  const activeCp = checkpoint?.id ?? "";
  // The leaving and on-the-bus counts are of people on board, so only "boarded" fits them.
  const canGetOff = checkpoint?.kind !== "departure" && checkpoint?.kind !== "bus";

  async function submit(riderLearnerId: string, event: StudentLeaderEvent) {
    if (!activeCp) return;
    setError(null);
    try {
      const outcome = await propose.mutateAsync({
        tripId: view.tripId,
        tripVersion: view.tripVersion,
        busId: view.busId,
        checkpointId: activeCp,
        riderLearnerId,
        event,
        recordedAt: new Date().toISOString(),
        clientId: globalThis.crypto.randomUUID(),
      });
      onNotice(outcome.queued ? "m66.groups.leaderQueued" : "m66.groups.leaderRecorded");
    } catch (err) {
      setError(m66ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <section
      aria-label={t("m66.groups.studentLeaderHeading")}
      className="space-y-3 rounded-md border border-border-default p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-text-primary">
          {t("m66.groups.studentLeaderHeading")} — {view.busLabel}
        </h4>
        <Badge tone="info">{t("m66.groups.provisionalNotice")}</Badge>
      </div>
      {view.checkpoints.length > 0 && (
        <div className="max-w-xs">
          <Select
            label={t("m66.journey.checkpointsLabel")}
            options={view.checkpoints.map((c) => ({ value: c.id, label: c.name }))}
            value={activeCp}
            className="min-h-11"
            onChange={(e) => setCheckpointId(e.target.value)}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <ul aria-label={t("m66.groups.studentLeaderRiders")} className="space-y-1.5">
        {view.riders.map((rider) => (
          <li
            key={rider.learnerId}
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default px-2.5 py-1.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-text-primary">{rider.name}</span>
              {rider.events.map((ev) => (
                <Badge key={ev} tone="neutral">
                  {t(`m66.groups.event.${camel(ev)}`)}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={!activeCp || propose.isPending}
                onClick={() => void submit(rider.learnerId, "boarded")}
              >
                {t("m66.groups.event.boarded")}
              </Button>
              {canGetOff && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="min-h-11"
                  disabled={!activeCp || propose.isPending}
                  onClick={() => void submit(rider.learnerId, "got_off")}
                >
                  {t("m66.groups.event.gotOff")}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
