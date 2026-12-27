import {
  TransportTripStatusSchema,
  type TransportRoute,
  type TransportTrip,
  type TransportTripStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useRecordBoardingScan,
  useTransportRoutes,
  useTransportTrips,
  useVehicles,
} from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM52Permission } from "./actionError";
import { LeaderSetup } from "./LeaderSetup";
import { BusDutyDialog } from "./BusDutyDialog";
import { DailyTripsDialog } from "./DailyTripsDialog";
import { DelayAlertDialog } from "./DelayAlertDialog";
import { card } from "./RoutesTab";
import { TripActions } from "./TripActions";
import { TripDetail } from "./TripDetail";

interface TripNotice {
  readonly key: MessageKey;
  readonly count?: number;
}

const TRIP_STATUS_TONE: Readonly<
  Record<TransportTripStatus, "info" | "brand" | "success" | "danger">
> = {
  scheduled: "info",
  running: "brand",
  completed: "success",
  cancelled: "danger",
};

/** Daily transport trips (M52, `m52.transport.read`). Trip details load only when a trip is opened. */
export function TripsTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [date, setDate] = useState("");
  const [status, setStatus] = useState<TransportTripStatus | "">("");
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [notice, setNotice] = useState<TripNotice | null>(null);

  const paging = usePageState();
  const trips = useTransportTrips({
    page: paging.page,
    pageSize: paging.pageSize,
    ...(date === "" ? {} : { date }),
    ...(status === "" ? {} : { status }),
  });
  const routes = useTransportRoutes();
  // Keeps the sender of queued scans ready, so that they leave before the end of the trip does.
  useRecordBoardingScan();
  const vehicles = useVehicles();

  const routeById = useMemo(
    () => new Map((routes.data?.items ?? []).map((row) => [row.id, row])),
    [routes.data],
  );
  const plateById = useMemo(
    () => new Map((vehicles.data?.items ?? []).map((row) => [row.id, row.plate])),
    [vehicles.data],
  );

  const statusOptions = [
    { value: "", label: t("m52.filter.allStatuses") },
    ...TransportTripStatusSchema.options.map((value) => ({
      value,
      label: t(`m52.trip.status.${camel(value)}`),
    })),
  ];

  const sorted = trips.data
    ? [...trips.data.items].sort((a, b) => b.date.localeCompare(a.date))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m52.tab.trips")}</h2>
        {canManage && <DailyTripsDialog />}
        {canManage && !online && (
          <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {notice.count !== undefined ? t(notice.key, { count: notice.count }) : t(notice.key)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Input
            type="date"
            label={t("m52.filter.date")}
            value={date}
            className="min-h-11"
            onChange={(event) => {
              setDate(event.target.value);
              paging.setPage(1);
              setSelectedTripId(null);
            }}
          />
        </div>
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m52.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as TransportTripStatus | "");
              paging.setPage(1);
              setSelectedTripId(null);
            }}
          />
        </div>
      </div>
      {!sorted ? (
        <TimeQueryState query={trips} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m52.tab.trips")} className="space-y-3">
          {sorted.map((trip) => {
            const open = selectedTripId === trip.id;
            return (
              <TripCard
                key={trip.id}
                trip={trip}
                route={routeById.get(trip.routeId)}
                plate={plateById.get(trip.vehicleId)}
                open={open}
                onToggle={() => setSelectedTripId(open ? null : trip.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={trips.data} loading={trips.isFetching} />
    </section>
  );
}

function TripCard({
  trip,
  route,
  plate,
  open,
  onToggle,
  onNotice,
}: {
  readonly trip: TransportTrip;
  readonly route: TransportRoute | undefined;
  readonly plate: string | undefined;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (notice: TripNotice) => void;
}) {
  const t = useText();
  const canManage = useM52Permission("m52.transport.manage");
  const formatCalDate = useCalendarDate();
  const routeTitle = route ? `${route.code} — ${route.name}` : t("m52.route.unknown");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold text-text-primary">{routeTitle}</h3>
          <div className="flex flex-wrap items-center gap-2 text-body-sm text-text-secondary">
            <span>{formatCalDate(trip.date)}</span>
            <span>{plate ?? t("m52.vehicle.unknown")}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            <Badge tone={TRIP_STATUS_TONE[trip.status]}>
              {t(`m52.trip.status.${camel(trip.status)}`)}
            </Badge>
            {trip.delayMinutes !== null && trip.delayMinutes > 0 && (
              <Badge tone="warning">
                {t("m52.trip.delayedBy", { minutes: trip.delayMinutes })}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canManage && trip.status === "scheduled" && <DailyTripsDialog trip={trip} />}
          {canManage && ["scheduled", "running"].includes(trip.status) && (
            <>
              <BusDutyDialog id={trip.id} />
              <LeaderSetup id={trip.id} />
            </>
          )}
          <TripActions trip={trip} onNotice={(key) => onNotice({ key })} />
          <DelayAlertDialog
            trip={trip}
            onSent={(count) => onNotice({ key: "m52.alert.sent", count })}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m52.trip.hideDetail" : "m52.trip.showDetail")}
          </Button>
        </div>
      </div>
      {open && <TripDetail trip={trip} route={route} onNotice={(key) => onNotice({ key })} />}
    </li>
  );
}
