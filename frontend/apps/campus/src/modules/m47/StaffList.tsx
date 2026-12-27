import type { StaffEmployment, StaffMember } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMe, usePositions, useStaffEmployments, useStaffMembers } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { Pager, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { useStaffNames } from "../../app/useStaffNames";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { dayIn, useStaffName } from "../m41/SessionSchedule";
import { EmploymentStatusDialog } from "./EmploymentStatusDialog";
import { useM47Permission } from "./actionError";
import { inHrOrder, matches, NO_FILTER, StaffFilters } from "./StaffFilters";
import { StaffOnboardingTasks } from "./StaffOnboardingTasks";
import { StaffRecordDialog } from "./StaffRecordDialog";

const STATUS_TONE = {
  onboarding: "info",
  active: "success",
  on_notice: "warning",
  left: "neutral",
} as const;

export interface HrQueryStateProps {
  readonly query: {
    readonly data: unknown;
    readonly isError: boolean;
    readonly error: unknown;
    readonly refetch: () => unknown;
  };
}

/** Shared loading / error / offline uncached state for M47 L1 reads. */
export function HrQueryState({ query }: HrQueryStateProps) {
  const t = useText();
  const online = useOnline();
  if (readFailed(query)) return <LoadState retry={query.refetch} />;
  if (!online && !query.data) return <EmptyState title={t("m47.offline.loadMore")} />;
  return <LoadState />;
}

/** Staff name from the HR staff list, else via `useStaffName`, with a numbered fallback when another person's name is unavailable. */
export function useHrStaffName() {
  const t = useText();
  const me = useMe();
  const names = useStaffNames();
  const staffName = useStaffName();
  const fallback = t("m41.sessions.staff");
  return (staffProfileId: string, index?: number) => {
    const listed = names.get(staffProfileId);
    if (listed !== undefined) return listed;
    const resolved = staffName(staffProfileId);
    if (resolved !== fallback) return resolved;
    if (
      me.data?.roleProfiles.some(
        (profile) => profile.id === staffProfileId && profile.personId === me.data.person.id,
      )
    ) {
      return me.data.person.legalName;
    }
    return index !== undefined
      ? t("m47.staff.numbered", { number: index + 1 })
      : t("m47.staff.unknown");
  };
}

/** Staff who work here now and have no employment record yet. */
function withoutRecord(members: readonly StaffMember[], today: string) {
  return members.filter(
    (row) =>
      row.staffEmploymentId === null && (row.effectiveTo === null || row.effectiveTo >= today),
  );
}

export interface StaffListProps {
  readonly selectedId: string | null;
  readonly onSelect: (staffEmploymentId: string | null) => void;
}

/** Staff employment records and onboarding checklist, with online-only management controls. */
export function StaffList({ selectedId, onSelect }: StaffListProps) {
  const t = useText();
  const calendarDate = useCalendarDate();
  const staff = useStaffEmployments();
  const positions = usePositions();
  const staffName = useHrStaffName();
  const members = useStaffMembers();
  const { timeZone } = useRuntime();
  const online = useOnline();
  const canManage = useM47Permission("m47.staff.manage");
  /** The record in the dialog; `"new"` adds one. */
  const [editing, setEditing] = useState<StaffEmployment | "new" | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [filter, setFilter] = useState(NO_FILTER);
  const paging = usePageState();

  if (!staff.data || readFailed(staff)) return <HrQueryState query={staff} />;

  const items = staff.data.items;
  const nameOf = (row: StaffEmployment) => staffName(row.staffProfileId, items.indexOf(row));
  const found = inHrOrder(items, nameOf).filter((row) => matches(row, nameOf(row), filter));
  const from = (paging.page - 1) * paging.pageSize;
  const missing = withoutRecord(members.data?.items ?? [], dayIn(timeZone, new Date()));
  const positionTitle = (positionId: string | null) => {
    if (positionId === null) return t("m47.staff.positionUnassigned");
    return (
      positions.data?.items.find((pos) => pos.id === positionId)?.title ??
      t("m47.staff.positionUnassigned")
    );
  };

  return (
    <section className="space-y-3" aria-labelledby="m47-staff-title">
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p
            role="status"
            className="rounded-md border border-border-default bg-bg-surface px-4 py-3 text-body-sm text-text-primary"
          >
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="m47-staff-title" className="text-section-title font-semibold text-text-primary">
          {t("m47.staff.title")}
        </h2>
        {canManage && (
          <Button
            className="min-h-11"
            disabled={!online || !members.data}
            onClick={() => setEditing("new")}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("m47.record.add")}
          </Button>
        )}
      </div>
      {canManage && missing.length > 0 && (
        <p className="text-body-sm text-text-secondary">
          {t("m47.record.missing", { count: missing.length })}
        </p>
      )}
      {editing !== null && (
        <StaffRecordDialog
          record={editing === "new" ? null : editing}
          members={members.data?.items ?? []}
          candidates={missing}
          positions={positions.data?.items ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => setNotice("m47.record.saved")}
        />
      )}
      {items.length === 0 ? (
        <EmptyState title={t("m47.staff.empty")} />
      ) : (
        <StaffFilters
          filter={filter}
          onChange={(next) => {
            setFilter(next);
            paging.setPage(1);
          }}
        />
      )}
      {items.length > 0 && found.length === 0 && <EmptyState title={t("m47.staff.noMatches")} />}
      {found.length > 0 && (
        <ul aria-label={t("m47.staff.label")} className="space-y-3">
          {found.slice(from, from + paging.pageSize).map((row) => {
            const selected = selectedId === row.id;
            const headingId = `m47-staff-${row.id}`;
            const managerIndex = row.lineManagerStaffProfileId
              ? items.findIndex((item) => item.staffProfileId === row.lineManagerStaffProfileId)
              : -1;
            const probation = row.probationEndsOn ? calendarDate(row.probationEndsOn) : null;
            return (
              <li
                key={row.id}
                className="min-w-0 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 id={headingId} className="break-words font-semibold text-text-primary">
                        {nameOf(row)}
                      </h3>
                      <Badge tone={STATUS_TONE[row.status]}>
                        {t(`m47.employmentStatus.${camel(row.status)}`)}
                      </Badge>
                    </div>
                    <p className="break-words text-body-sm text-text-secondary">
                      {t("m47.staff.employeeNumber", { number: row.employeeNumber })} ·{" "}
                      {positionTitle(row.positionId)} ·{" "}
                      {t(`m47.employmentType.${camel(row.employmentType)}`)}
                    </p>
                    <p className="text-body-sm text-text-secondary">
                      {t("m47.staff.started", { date: calendarDate(row.startDate) })}
                      {row.endDate &&
                        ` · ${t("m47.staff.ended", { date: calendarDate(row.endDate) })}`}
                      {probation && ` · ${t("m47.staff.probation", { date: probation })}`}
                    </p>
                    {row.lineManagerStaffProfileId && (
                      <p className="break-words text-body-sm text-text-secondary">
                        {t("m47.staff.lineManager", {
                          name: staffName(
                            row.lineManagerStaffProfileId,
                            managerIndex >= 0 ? managerIndex : undefined,
                          ),
                        })}
                      </p>
                    )}
                    {row.leftReason && (
                      <p className="text-body-sm text-text-secondary">
                        {t("m47.staff.leftReason", {
                          reason: t(`m47.leftReason.${camel(row.leftReason)}`),
                        })}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-start gap-2 shrink-0">
                    {canManage && row.status !== "left" && (
                      <Button
                        variant="secondary"
                        className="min-h-11 shrink-0"
                        disabled={!online || !members.data}
                        aria-describedby={headingId}
                        onClick={() => setEditing(row)}
                      >
                        <Pencil className="h-4 w-4" aria-hidden="true" />
                        {t("common.edit")}
                      </Button>
                    )}
                    <EmploymentStatusDialog
                      staffEmploymentId={row.id}
                      status={row.status}
                      startDate={row.startDate}
                      describedBy={headingId}
                      onNotice={setNotice}
                    />
                    <Button
                      variant={selected ? "primary" : "secondary"}
                      className="min-h-11 shrink-0"
                      aria-expanded={selected}
                      aria-describedby={headingId}
                      onClick={() => onSelect(selected ? null : row.id)}
                    >
                      {t(selected ? "m47.staff.hideOnboarding" : "m47.staff.showOnboarding")}
                    </Button>
                  </div>
                </div>
                {selected && (
                  <StaffOnboardingTasks staffEmploymentId={row.id} onNotice={setNotice} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={{ total: found.length }} loading={false} />
    </section>
  );
}
