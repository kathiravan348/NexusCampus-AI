import type { DriverAssignment, StopAssignment } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useDriverAssignments,
  useStopAssignments,
  useTransportRoutes,
  useVehicles,
} from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, usePageState } from "../../app/Pager";
import { LearnerField } from "../../app/PersonField";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { useCalendarDate } from "../m38/SupportPlanList";
import { dayIn, useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM52Permission } from "./actionError";
import { EndStopAssignmentButton, StopAssignmentDialog } from "./AssignmentDialogs";
import { card } from "./RoutesTab";

/** Stop assignments list (M52): server-scoped to own children for guardians, tenant-wide for crew/managers. */
export function StopAssignmentsList({
  headingKey = "m52.assignments.stopsHeading",
}: {
  readonly headingKey?: MessageKey;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM52Permission("m52.transport.manage");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [routeId, setRouteId] = useState("");
  const [learnerId, setLearnerId] = useState("");
  const paging = usePageState();
  const assignments = useStopAssignments({
    page: paging.page,
    pageSize: paging.pageSize,
    ...(routeId ? { routeId } : {}),
    ...(learnerId ? { learnerId } : {}),
  });
  const routes = useTransportRoutes();

  const { routeLabels, stopNames } = useMemo(() => {
    const rMap = new Map<string, string>();
    const sMap = new Map<string, string>();
    for (const route of routes.data?.items ?? []) {
      rMap.set(route.id, `${route.code} — ${route.name}`);
      for (const stop of route.stops) {
        // Two routes may use the same id for different stops.
        sMap.set(`${route.id}/${stop.id}`, stop.name);
      }
    }
    return { routeLabels: rMap, stopNames: sMap };
  }, [routes.data]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t(headingKey)}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <StopAssignmentDialog onNotice={setNotice} />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m52.action.offline")}</p>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      {canManage && (
        <div className="flex flex-wrap items-end gap-3">
          <Select
            label={t("m52.stopAssignment.route")}
            containerClassName="w-full sm:w-72"
            value={routeId}
            options={[
              { value: "", label: t("m52.filter.allRoutes") },
              ...[...routeLabels].map(([value, label]) => ({ value, label })),
            ]}
            onChange={(event) => {
              setRouteId(event.target.value);
              paging.setPage(1);
            }}
          />
          <LearnerField
            label={t("m22.filter.learner")}
            noneLabel={t("m22.filter.allLearners")}
            containerClassName="w-full sm:w-64"
            value={learnerId}
            onChange={(id) => {
              setLearnerId(id);
              paging.setPage(1);
            }}
          />
        </div>
      )}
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
              stopName={stopNames.get(`${row.routeId}/${row.stopId}`) ?? t("m52.stop.unknown")}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={assignments.data} loading={assignments.isFetching} />
    </section>
  );
}

function StopAssignmentCard({
  assignment,
  routeLabel,
  stopName,
  onNotice,
}: {
  readonly assignment: StopAssignment;
  readonly routeLabel: string;
  readonly stopName: string;
  readonly onNotice: (key: MessageKey) => void;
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
      <div className="pt-1">
        <EndStopAssignmentButton assignment={assignment} onNotice={onNotice} />
      </div>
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
