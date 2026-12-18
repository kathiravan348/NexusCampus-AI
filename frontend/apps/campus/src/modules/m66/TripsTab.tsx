import { TripStatusSchema, type Trip, type TripStatus } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useTrips } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { TripDetail } from "./TripDetail";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

const TRIP_STATUS_TONE: Readonly<
  Record<TripStatus, "neutral" | "info" | "brand" | "warning" | "success" | "danger">
> = {
  planning: "neutral",
  open_for_consent: "info",
  confirmed: "brand",
  running: "warning",
  completed: "success",
  cancelled: "danger",
};

/** Trips list (M66, `m66.trips.read`). Opening a trip mounts `TripDetail` (one open at a time). */
export function TripsTab({
  canManage,
  staffProfileIds,
}: {
  readonly canManage: boolean;
  readonly staffProfileIds: ReadonlySet<string>;
}) {
  const t = useText();
  const [status, setStatus] = useState<TripStatus | "">("");
  const [openTripId, setOpenTripId] = useState<string | null>(null);

  const trips = useTrips(status === "" ? {} : { status });
  const staffName = useStaffName();

  const statusOptions = [
    { value: "", label: t("m66.filter.allStatuses") },
    ...TripStatusSchema.options.map((value) => ({
      value,
      label: t(`m66.trip.status.${camel(value)}`),
    })),
  ];

  const sorted = trips.data
    ? [...trips.data.items].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    : null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m66.tab.trips")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m66.filter.status")}
          options={statusOptions}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as TripStatus | "");
            setOpenTripId(null);
          }}
        />
      </div>
      {!sorted ? (
        <TimeQueryState query={trips} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m66.tab.trips")} className="space-y-3">
          {sorted.map((trip) => {
            const open = openTripId === trip.id;
            const isTripStaff =
              staffProfileIds.has(trip.leaderStaffProfileId) ||
              trip.staffStaffProfileIds.some((id) => staffProfileIds.has(id));
            return (
              <TripCard
                key={trip.id}
                trip={trip}
                leaderName={staffName(trip.leaderStaffProfileId)}
                canViewRisks={canManage || isTripStaff}
                open={open}
                onToggle={() => setOpenTripId(open ? null : trip.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TripCard({
  trip,
  leaderName,
  canViewRisks,
  open,
  onToggle,
}: {
  readonly trip: Trip;
  readonly leaderName: string;
  readonly canViewRisks: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{trip.title}</h3>
            <Badge tone={TRIP_STATUS_TONE[trip.status]}>
              {t(`m66.trip.status.${camel(trip.status)}`)}
            </Badge>
            <Badge tone="neutral">{t("m66.trip.version", { version: trip.currentVersion })}</Badge>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{t("m66.trip.leader", { name: leaderName })}</span>
            <span>{t("m66.trip.learners", { count: trip.learnerIds.length })}</span>
          </div>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t(open ? "m66.trip.hideDetails" : "m66.trip.showDetails")}
        </Button>
      </div>
      {open && <TripDetail trip={trip} canViewRisks={canViewRisks} />}
    </li>
  );
}
