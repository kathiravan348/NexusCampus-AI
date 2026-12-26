import {
  LinkedTripOccasionKindSchema,
  TripStatusSchema,
  type Trip,
  type TripStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMe, useTrips } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { TripDetail } from "./TripDetail";
import { TripDialog, type StaffOption } from "./TripDialogs";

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
  const online = useOnline();
  const me = useMe();
  const [status, setStatus] = useState<TripStatus | "">("");
  const [openTripId, setOpenTripId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  const initialOccasion = useMemo(() => {
    const rawKind = searchParams.get("occasion");
    const sourceId = searchParams.get("sourceId");
    const parsed = LinkedTripOccasionKindSchema.safeParse(rawKind);
    if (parsed.success && sourceId) {
      return { kind: parsed.data, sourceId };
    }
    return undefined;
  }, [searchParams]);

  const trips = useTrips(status === "" ? {} : { status });
  const staffName = useStaffName();

  const staffOptions = useMemo<readonly StaffOption[]>(() => {
    const ids = new Set<string>();
    for (const p of me.data?.roleProfiles ?? []) {
      if (p.kind === "staff" && p.status === "active") ids.add(p.id);
    }
    for (const tr of trips.data?.items ?? []) {
      ids.add(tr.leaderStaffProfileId);
      for (const id of tr.staffStaffProfileIds) ids.add(id);
    }
    const ownName = me.data?.person.preferredName ?? me.data?.person.legalName;
    return [...ids].map((id) => ({
      id,
      label: staffProfileIds.has(id) && ownName ? ownName : staffName(id),
    }));
  }, [me.data, trips.data, staffProfileIds, staffName]);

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m66.tab.trips")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <TripDialog
            key={initialOccasion ? `${initialOccasion.kind}:${initialOccasion.sourceId}` : "new"}
            {...(initialOccasion
              ? {
                  initialOccasion,
                  defaultOpen: true,
                  onCloseInitial: () => setSearchParams({}, { replace: true }),
                }
              : {})}
            staffOptions={staffOptions}
            onNotice={setNotice}
          />
          {canManage && !online && (
            <p className="text-body-sm text-text-secondary">{t("m66.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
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
            const isTripLeader = staffProfileIds.has(trip.leaderStaffProfileId);
            const isTripStaff =
              isTripLeader || trip.staffStaffProfileIds.some((id) => staffProfileIds.has(id));
            return (
              <TripCard
                key={trip.id}
                trip={trip}
                leaderName={staffName(trip.leaderStaffProfileId)}
                staffOptions={staffOptions}
                canViewRisks={canManage || isTripStaff}
                isTripLeader={isTripLeader}
                isTripStaff={isTripStaff}
                open={open}
                onToggle={() => setOpenTripId(open ? null : trip.id)}
                onNotice={setNotice}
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
  staffOptions,
  canViewRisks,
  isTripLeader,
  isTripStaff,
  open,
  onToggle,
  onNotice,
}: {
  readonly trip: Trip;
  readonly leaderName: string;
  readonly staffOptions: readonly StaffOption[];
  readonly canViewRisks: boolean;
  readonly isTripLeader: boolean;
  readonly isTripStaff: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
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
        <div className="flex flex-wrap items-center gap-2">
          <TripDialog trip={trip} staffOptions={staffOptions} onNotice={onNotice} />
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
      </div>
      {open && (
        <TripDetail
          trip={trip}
          canViewRisks={canViewRisks}
          isTripLeader={isTripLeader}
          isTripStaff={isTripStaff}
          staffOptions={staffOptions}
          onNotice={onNotice}
        />
      )}
    </li>
  );
}
