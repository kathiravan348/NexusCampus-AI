import type { DriverAssignment, StopAssignment } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useDriverAssignments,
  useStopAssignments,
  useTransportRoutes,
  useVehicles,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useMemo } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useCalendarDate } from "../m38/SupportPlanList";
import { dayIn, useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./RoutesTab";

/** Stop assignments list (M52): server-scoped to own children for guardians, tenant-wide for crew/managers. */
export function StopAssignmentsList({
  headingKey = "m52.assignments.stopsHeading",
}: {
  readonly headingKey?: MessageKey;
}) {
  const t = useText();
  const assignments = useStopAssignments();
  const routes = useTransportRoutes();

  const { routeLabels, stopNames } = useMemo(() => {
    const rMap = new Map<string, string>();
    const sMap = new Map<string, string>();
    for (const route of routes.data?.items ?? []) {
      rMap.set(route.id, `${route.code} — ${route.name}`);
      for (const stop of route.stops) {
        sMap.set(stop.id, stop.name);
      }
    }
    return { routeLabels: rMap, stopNames: sMap };
  }, [routes.data]);

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t(headingKey)}</h2>
      {!assignments.data ? (
        <TimeQueryState query={assignments} />
      ) : assignments.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t(headingKey)} className="grid gap-3 sm:grid-cols-2">
          {assignments.data.items.map((row) => (
            <StopAssignmentCard
              key={row.id}
              assignment={row}
              routeLabel={routeLabels.get(row.routeId) ?? t("m52.route.unknown")}
              stopName={stopNames.get(row.stopId) ?? t("m52.stop.unknown")}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function StopAssignmentCard({
  assignment,
  routeLabel,
  stopName,
}: {
  readonly assignment: StopAssignment;
  readonly routeLabel: string;
  readonly stopName: string;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const formatCalDate = useCalendarDate();
  const learnerName = usePatientName("learner", assignment.learnerId);
  const today = dayIn(timeZone, new Date());
  const ended = assignment.validTo !== null && assignment.validTo < today;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{learnerName}</h3>
        {ended && <Badge tone="neutral">{t("m52.badge.ended")}</Badge>}
      </div>
      <p className="text-body-sm text-text-primary">{routeLabel}</p>
      <p className="text-body-sm text-text-secondary">{stopName}</p>
      <p className="text-body-sm text-text-secondary">
        {assignment.validTo === null
          ? t("m52.dates.from", { from: formatCalDate(assignment.validFrom) })
          : t("m52.dates.period", {
              from: formatCalDate(assignment.validFrom),
              to: formatCalDate(assignment.validTo),
            })}
      </p>
    </li>
  );
}

/** Driver and learner stop assignments (M52, `m52.transport.manage` only). */
export function AssignmentsTab() {
  return (
    <div className="space-y-6">
      <DriverAssignmentsSection />
      <StopAssignmentsList />
    </div>
  );
}

function DriverAssignmentsSection() {
  const t = useText();
  const assignments = useDriverAssignments();
  const vehicles = useVehicles();
  const staffName = useStaffName();

  const plateById = useMemo(
    () => new Map((vehicles.data?.items ?? []).map((row) => [row.id, row.plate])),
    [vehicles.data],
  );

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m52.assignments.driversHeading")}</h2>
      {!assignments.data ? (
        <TimeQueryState query={assignments} />
      ) : assignments.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m52.assignments.driversHeading")} className="grid gap-3 sm:grid-cols-2">
          {assignments.data.items.map((row) => (
            <DriverAssignmentCard
              key={row.id}
              assignment={row}
              plate={plateById.get(row.vehicleId) ?? t("m52.vehicle.unknown")}
              driverName={staffName(row.driverStaffProfileId)}
              attendantName={
                row.attendantStaffProfileId === null ? null : staffName(row.attendantStaffProfileId)
              }
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function DriverAssignmentCard({
  assignment,
  plate,
  driverName,
  attendantName,
}: {
  readonly assignment: DriverAssignment;
  readonly plate: string;
  readonly driverName: string;
  readonly attendantName: string | null;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const formatCalDate = useCalendarDate();
  const today = dayIn(timeZone, new Date());
  const ended = assignment.validTo !== null && assignment.validTo < today;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{plate}</h3>
        {ended && <Badge tone="neutral">{t("m52.badge.ended")}</Badge>}
      </div>
      <p className="text-body-sm text-text-primary">
        {t("m52.assignments.driver", { name: driverName })}
      </p>
      {attendantName !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m52.assignments.attendant", { name: attendantName })}
        </p>
      )}
      <p className="text-body-sm text-text-secondary">
        {assignment.validTo === null
          ? t("m52.dates.from", { from: formatCalDate(assignment.validFrom) })
          : t("m52.dates.period", {
              from: formatCalDate(assignment.validFrom),
              to: formatCalDate(assignment.validTo),
            })}
      </p>
    </li>
  );
}
