import type {
  JourneyCheckpoint,
  JourneyMarkStatus,
  JourneyPersonState,
  JourneyPersonStateStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useRecordJourneyMark,
  useThisDeviceId,
  useTripJourney,
  useTripJourneyExceptions,
} from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { m66ErrorKey } from "./actionError";
import { personKey, usePendingJourneyWrites, withPendingJourney } from "./journeyPending";
import { JourneyClearanceDialog } from "./JourneyClearanceDialog";
import { JourneyPlanDialog } from "./JourneyPlanDialog";
import { JourneyPrintSheet } from "./JourneyPrintSheet";

const STATUS_TONE: Readonly<Record<JourneyPersonStateStatus, "neutral" | "success" | "danger">> = {
  unmarked: "neutral",
  present: "success",
  missing: "danger",
};

/**
 * M66 Journey attendance checkpoints (NEX-831, ENH-M66-004): ordered counts, versioned learners,
 * staff and helpers, offline-capable append-only marks and departure clearance, and printable backup.
 */
export function JourneyCheckpointsSection({
  tripId,
  onNotice,
}: {
  readonly tripId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const deviceId = useThisDeviceId();
  const journey = useTripJourney(tripId);
  const pending = usePendingJourneyWrites(tripId);
  const recordMark = useRecordJourneyMark();
  const [showReasons, setShowReasons] = useState(false);
  const [part, setPart] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const exceptions = useTripJourneyExceptions(tripId, showReasons && online);

  if (!journey.data) return <TimeQueryState query={journey} />;
  const { view: whole, waiting } = withPendingJourney(journey.data, pending);
  // Night and morning checks are taken by room under Overnight stays, by staff on duty.
  const view = {
    ...whole,
    checkpoints: whole.checkpoints.filter((cp) => !cp.kind.endsWith("_check")),
  };
  const canMarkNow =
    view.canRecord &&
    (view.tripStatus === "confirmed" || view.tripStatus === "running") &&
    deviceId !== null;
  const parts = [
    ...(view.checkpoints[0]?.busCounts ?? []).map((b) => ({
      value: `bus:${b.busId}`,
      label: b.label,
    })),
    ...(view.checkpoints[0]?.groupCounts ?? []).map((g) => ({
      value: `group:${g.groupId}`,
      label: g.label,
    })),
  ];
  const inPart = (p: JourneyPersonState) =>
    !parts.some((o) => o.value === part) ||
    part === `bus:${p.busId}` ||
    part === `group:${p.groupId}`;
  const hasAnyReason = view.checkpoints.some((cp) => cp.clearance?.hasReason);

  async function submitMark(
    cp: JourneyCheckpoint,
    person: JourneyPersonState,
    status: JourneyMarkStatus,
  ) {
    if (deviceId === null) return;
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
        ...(person.busId ? { busId: person.busId } : {}),
        ...(person.groupId ? { groupId: person.groupId } : {}),
      });
      onNotice(outcome.queued ? "m66.journey.markQueued" : "m66.journey.markSaved");
    } catch (err) {
      setError(m66ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <section aria-label={t("m66.journey.heading")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium text-text-primary">{t("m66.journey.heading")}</h4>
          <Badge tone="neutral">{t("m66.trip.version", { version: view.tripVersion })}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <JourneyPlanDialog view={view} onNotice={onNotice} />
          <JourneyPrintSheet view={view} />
          {hasAnyReason && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={!online}
              onClick={() => setShowReasons((prev) => !prev)}
            >
              {showReasons ? t("m66.journey.hideReasons") : t("m66.journey.showReasons")}
            </Button>
          )}
        </div>
      </div>

      {view.canRecord &&
        (view.tripStatus === "confirmed" || view.tripStatus === "running") &&
        deviceId === null && (
          <p className="text-body-sm text-text-secondary">{t("m66.rollCall.deviceRequired")}</p>
        )}

      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}

      {parts.length > 0 && (
        <div className="max-w-xs">
          <Select
            label={t("m66.groups.showPart")}
            options={[{ value: "", label: t("m66.groups.everyone") }, ...parts]}
            value={part}
            className="min-h-11"
            onChange={(e) => setPart(e.target.value)}
          />
        </div>
      )}

      {view.checkpoints.length === 0 ? (
        <EmptyState title={t("m66.journey.empty")} />
      ) : (
        <ol aria-label={t("m66.journey.checkpointsLabel")} className="space-y-3">
          {view.checkpoints.map((cp) => {
            const exceptionItem = showReasons
              ? exceptions.data?.items.find((item) => item.clearanceId === cp.clearance?.id)
              : undefined;
            return (
              <li
                key={cp.id}
                className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-text-primary">
                      {cp.position + 1}. {cp.name}
                    </span>
                    <Badge tone="info">{t(`m66.journey.kind.${camel(cp.kind)}`)}</Badge>
                    <Badge tone={cp.cleared ? "success" : "warning"}>
                      {cp.cleared ? t("m66.journey.cleared") : t("m66.journey.notCleared")}
                    </Badge>
                    {waiting.has(cp.id) && <Badge tone="info">{t("common.pending")}</Badge>}
                  </div>
                  <JourneyClearanceDialog view={view} checkpoint={cp} onNotice={onNotice} />
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
                  <span>{cp.place}</span>
                  {cp.plannedAt && (
                    <span>{formatDateTime(cp.plannedAt, { locale: safeLocale, timeZone })}</span>
                  )}
                  <span>
                    {t("m66.journey.counts", {
                      expected: cp.expectedCount,
                      confirmed: cp.confirmedCount,
                      missing: cp.missingCount,
                    })}
                  </span>
                </div>
                {((cp.busCounts?.length ?? 0) > 0 || (cp.groupCounts?.length ?? 0) > 0) && (
                  <div className="flex flex-wrap gap-1.5">
                    {cp.busCounts?.map((b) => (
                      <Badge key={b.busId} tone="neutral">
                        {b.label}: {b.confirmedCount}/{b.expectedCount}
                      </Badge>
                    ))}
                    {cp.groupCounts?.map((g) => (
                      <Badge key={g.groupId} tone="neutral">
                        {g.label}: {g.confirmedCount}/{g.expectedCount}
                      </Badge>
                    ))}
                    {cp.unplacedCount && cp.unplacedCount.expectedCount > 0 && (
                      <Badge tone="warning">
                        {t("m66.groups.unplacedCount", {
                          confirmed: cp.unplacedCount.confirmedCount,
                          expected: cp.unplacedCount.expectedCount,
                        })}
                      </Badge>
                    )}
                  </div>
                )}
                {showReasons && cp.clearance?.hasReason && (
                  <p className="text-body-sm text-text-secondary">
                    {exceptionItem?.reason
                      ? t("m66.journey.reasonLabel", { reason: exceptionItem.reason })
                      : t("m66.journey.reasonUnavailable")}
                  </p>
                )}
                <ul aria-label={cp.name} className="space-y-1.5">
                  {cp.people.filter(inPart).map((person) => (
                    <li
                      key={`${cp.id}:${person.kind}:${person.refId}`}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default px-2.5 py-1.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-text-primary">{person.name}</span>
                        <Badge tone="neutral">{t(`m66.journey.personKind.${person.kind}`)}</Badge>
                        {person.roleLabel && (
                          <span className="text-text-secondary">{person.roleLabel}</span>
                        )}
                        {person.busLabel && (
                          <span className="text-text-secondary">
                            {[person.busLabel, person.groupLabel].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={STATUS_TONE[person.status]}>
                          {t(`m66.journey.status.${person.status}`)}
                        </Badge>
                        {waiting.has(personKey(cp.id, person.kind, person.refId)) && (
                          <Badge tone="info">{t("common.pending")}</Badge>
                        )}
                        {canMarkNow && (
                          <>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="min-h-11"
                              disabled={recordMark.isPending}
                              onClick={() => void submitMark(cp, person, "present")}
                            >
                              {t("m66.journey.markPresent")}
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              className="min-h-11"
                              disabled={recordMark.isPending}
                              onClick={() => void submitMark(cp, person, "missing")}
                            >
                              {t("m66.journey.markMissing")}
                            </Button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
