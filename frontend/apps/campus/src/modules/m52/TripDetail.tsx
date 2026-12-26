import { TransferList } from "./TransferList";
import {
  hasLocation,
  type BoardingEvent,
  type BoardingScan,
  type RouteStop,
  type TransportRoute,
  type TransportTrip,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  ApiRequestError,
  useBoardingScans,
  useDelayAlerts,
  useVehiclePositions,
} from "@nexus/services";
import { Badge } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM52Permission } from "./actionError";
import { PositionExpiry } from "./PositionExpiry";
import { BoardingScanForm } from "./BoardingScanForm";

const SCAN_EVENT_TONE: Readonly<Record<BoardingEvent, "success" | "info" | "warning">> = {
  boarded: "success",
  alighted: "info",
  absent: "warning",
};

function closestStop(
  routeStops: readonly RouteStop[],
  latitude: number,
  longitude: number,
): RouteStop | null {
  const stops = routeStops.filter(hasLocation);
  if (stops.length === 0) return null;
  const cosLat = Math.cos((latitude * Math.PI) / 180);
  let best = stops[0]!;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const stop of stops) {
    const dLat = stop.latitude - latitude;
    const dLon = (stop.longitude - longitude) * cosLat;
    const dist = dLat * dLat + dLon * dLon;
    if (dist < bestDist) {
      bestDist = dist;
      best = stop;
    }
  }
  return best;
}

/**
 * Trip detail panel (M52): positions as closest stop (no raw coordinates), boarding scans (server-scoped),
 * and delay alerts. Mounted only when a trip is opened so these endpoints are never called eagerly.
 */
export function TripDetail({
  trip,
  route,
  onNotice,
}: {
  readonly trip: TransportTrip;
  readonly route: TransportRoute | undefined;
  readonly onNotice?: (key: MessageKey) => void;
}) {
  const t = useText();
  const [localNotice, setLocalNotice] = useState<MessageKey | null>(null);
  const handleNotice = (key: MessageKey) => {
    if (onNotice) onNotice(key);
    else setLocalNotice(key);
  };
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const formatTime = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });

  const canManage = useM52Permission("m52.transport.manage");
  const positions = useVehiclePositions(trip.id);
  const scans = useBoardingScans({ tripId: trip.id });
  const alerts = useDelayAlerts({ tripId: trip.id });

  const stops = useMemo(() => route?.stops ?? [], [route]);
  const stopNames = useMemo(() => new Map(stops.map((stop) => [stop.id, stop.name])), [stops]);

  const { latestByLearner, countByLearner } = useMemo(() => {
    const latest = new Map<string, { readonly id: string; readonly at: number }>();
    const counts = new Map<string, number>();
    for (const scan of scans.data?.items ?? []) {
      counts.set(scan.learnerId, (counts.get(scan.learnerId) ?? 0) + 1);
      const time = Date.parse(scan.at);
      const prev = latest.get(scan.learnerId);
      if (!prev || time >= prev.at) {
        latest.set(scan.learnerId, { id: scan.id, at: time });
      }
    }
    return {
      latestByLearner: new Map(
        [...latest.entries()].map(([learnerId, row]) => [learnerId, row.id]),
      ),
      countByLearner: counts,
    };
  }, [scans.data]);

  const positionsNotScoped =
    positions.isError &&
    positions.error instanceof ApiRequestError &&
    positions.error.status === 404;

  return (
    <div className="space-y-4 border-t border-border-default pt-3">
      {canManage && (trip.status === "running" || trip.status === "completed") && (
        <TransferList key={trip.id} id={trip.id} manager />
      )}
      <div className="space-y-2">
        <h4 className="text-body-sm font-semibold text-text-primary">
          {t("m52.trip.positionsHeading")}
        </h4>
        {positionsNotScoped ? (
          <p className="text-body-sm text-text-secondary">{t("m52.trip.noPositions")}</p>
        ) : !positions.data ? (
          <TimeQueryState query={positions} />
        ) : positions.data.items.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m52.trip.noPositions")}</p>
        ) : (
          <ul aria-label={t("m52.trip.positionsHeading")} className="space-y-1.5">
            {positions.data.items.map((pos) => {
              const nearest = closestStop(stops, pos.latitude, pos.longitude);
              return (
                <li
                  key={`${pos.tripId}:${pos.at}`}
                  className="flex flex-wrap items-baseline justify-between gap-2 text-body-sm"
                >
                  <span className="text-text-primary">
                    {nearest
                      ? t("m52.trip.nearStop", { stop: nearest.name })
                      : t("m52.trip.positionRecorded")}
                  </span>
                  <span className="text-text-secondary">{formatTime(pos.at)}</span>
                  {canManage && <PositionExpiry position={pos} time={formatTime(pos.at)} />}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-body-sm font-semibold text-text-primary">
            {t("m52.trip.scansHeading")}
          </h4>
          <BoardingScanForm trip={trip} route={route} onNotice={handleNotice} />
        </div>
        {localNotice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(localNotice)}
          </p>
        )}
        {!scans.data ? (
          <TimeQueryState query={scans} />
        ) : scans.data.items.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m52.trip.noScans")}</p>
        ) : (
          <ul aria-label={t("m52.trip.scansHeading")} className="space-y-2">
            {scans.data.items.map((scan) => (
              <BoardingScanRow
                key={scan.id}
                scan={scan}
                stopName={stopNames.get(scan.stopId) ?? t("m52.stop.unknown")}
                time={formatTime(scan.at)}
                hasMultiple={(countByLearner.get(scan.learnerId) ?? 0) > 1}
                isLatest={latestByLearner.get(scan.learnerId) === scan.id}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2">
        <h4 className="text-body-sm font-semibold text-text-primary">
          {t("m52.trip.alertsHeading")}
        </h4>
        {!alerts.data ? (
          <TimeQueryState query={alerts} />
        ) : alerts.data.items.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m52.trip.noAlerts")}</p>
        ) : (
          <ul aria-label={t("m52.trip.alertsHeading")} className="space-y-2">
            {alerts.data.items.map((alert) => (
              <li
                key={alert.id}
                className="min-w-0 space-y-1 break-words rounded-md border border-border-default p-2.5 text-body-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="warning">
                    {t("m52.trip.delayedBy", { minutes: alert.delayMinutes })}
                  </Badge>
                  <span className="text-text-secondary">{formatTime(alert.sentAt)}</span>
                </div>
                <p className="text-text-primary">{alert.message}</p>
                {canManage && (
                  <p className="text-text-secondary">
                    {t("m52.alert.reached", {
                      delivered: alert.delivered,
                      recipients: alert.recipients,
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function BoardingScanRow({
  scan,
  stopName,
  time,
  hasMultiple,
  isLatest,
}: {
  readonly scan: BoardingScan;
  readonly stopName: string;
  readonly time: string;
  readonly hasMultiple: boolean;
  readonly isLatest: boolean;
}) {
  const t = useText();
  const learnerName = usePatientName("learner", scan.learnerId);

  return (
    <li className="min-w-0 space-y-1 break-words rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-medium text-text-primary">{learnerName}</span>
        <span className="text-text-secondary">{time}</span>
      </div>
      <p className="text-text-secondary">{stopName}</p>
      <div className="flex flex-wrap gap-1.5">
        <Badge tone={SCAN_EVENT_TONE[scan.event]}>{t(`m52.scan.event.${camel(scan.event)}`)}</Badge>
        <Badge tone="neutral">{t(`m52.scan.method.${camel(scan.method)}`)}</Badge>
        {hasMultiple && (
          <Badge tone={isLatest ? "info" : "neutral"}>
            {t(isLatest ? "m52.scan.latest" : "m52.scan.earlier")}
          </Badge>
        )}
      </div>
    </li>
  );
}
