import { getDirection, useText } from "@nexus/i18n";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import {
  useCoverAssignments,
  useCoverRequests,
  useMarkCoverDone,
  useMe,
  useServices,
} from "@nexus/services";
import { Badge, EmptyState, Input, Tabs } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { AssignmentActions } from "./AssignmentActions";
import { LoadsTab } from "./LoadsTab";
import { RequestsTab } from "./RequestsTab";

function institutionDate(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function useQueuedCover() {
  const { db, scope } = useServices();
  const [ids, setIds] = useState<ReadonlySet<string> | null>(null);

  useEffect(() => {
    if (!scope) return;
    let active = true;
    const load = () => {
      void listOutbox(db, scope).then(
        (entries) => {
          if (!active) return;
          const pending = new Set<string>();
          for (const entry of entries) {
            if (
              entry.moduleId === "M51" &&
              entry.operation === "cover.done" &&
              (entry.status === "pending" || entry.status === "syncing")
            ) {
              const payload = entry.payload as { coverAssignmentId?: string };
              if (typeof payload?.coverAssignmentId === "string") {
                pending.add(payload.coverAssignmentId);
              }
            }
          }
          setIds(pending);
        },
        () => {
          if (active) setIds(null);
        },
      );
    };
    load();
    const unsubscribe = subscribeOutbox(db, scope, load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db, scope]);

  return ids;
}

export function CoverPage() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const me = useMe();
  const online = useOnline();
  const today = institutionDate(timeZone);
  const [date, setDate] = useState(today);
  const [tab, setTab] = useState("requests");
  const requests = useCoverRequests(date || today);
  const assignments = useCoverAssignments(null, date || today);
  // Keep the replay handler mounted across tabs and selection changes.
  const markDone = useMarkCoverDone();
  const queued = useQueuedCover();
  const manager = me.data?.permissions.includes("m51.cover.manage") ?? false;
  const ownProfile = me.data?.roleProfiles.find(
    (p) =>
      p.kind === "staff" &&
      p.personId === me.data?.person.id &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (p.effectiveTo === null || p.effectiveTo >= today),
  );
  const ownAssignments = assignments.data?.items.flatMap((row) => {
    if (row.coverStaffProfileId !== ownProfile?.id) return [];
    const request = requests.data?.items.find((item) => item.id === row.coverRequestId);
    const period = request?.periods.find((item) => item.timetableSlotId === row.timetableSlotId);
    return request && period ? [{ row, request, period }] : [];
  });
  const activeTab = tab === "loads" && !manager ? "requests" : tab;

  return (
    <div className="min-w-0 space-y-4 [&_[role=tab]]:min-h-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m51.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m51.page.intro")}</p>
        {!online && (
          <p role="status" className="text-body-sm text-text-secondary">
            {t("m51.page.offline")}
          </p>
        )}
        {activeTab !== "loads" && <LastSynced updatedAt={requests.dataUpdatedAt} />}
      </header>
      {activeTab !== "loads" && (
        <Input
          type="date"
          label={t("m51.page.date")}
          value={date}
          onChange={(event) => setDate(event.target.value)}
          className="min-h-11"
          containerClassName="max-w-sm"
        />
      )}
      <Tabs
        ariaLabel={t("m51.nav.title")}
        dir={getDirection(locale)}
        value={activeTab}
        onValueChange={setTab}
        items={[
          {
            value: "requests",
            label: t("m51.tab.requests"),
            content: date ? (
              <RequestsTab key={date} query={requests} manager={manager} today={today} />
            ) : (
              <EmptyState title={t("m51.page.chooseDate")} />
            ),
          },
          {
            value: "mine",
            label: t("m51.tab.mine"),
            content: !date ? (
              <EmptyState title={t("m51.page.chooseDate")} />
            ) : !me.data ? (
              <TimeQueryState query={me} />
            ) : !requests.data ? (
              <TimeQueryState query={requests} />
            ) : !ownAssignments ? (
              <TimeQueryState query={assignments} />
            ) : ownAssignments.length === 0 ? (
              <EmptyState title={t("m51.mine.empty")} />
            ) : (
              <ul aria-label={t("m51.tab.mine")} className="space-y-3">
                {ownAssignments.map(({ row, request, period }) => (
                  <li
                    key={row.id}
                    className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                  >
                    <p className="font-semibold text-text-primary">
                      {t("m51.period.hours", { start: period.startsAt, end: period.endsAt })}
                    </p>
                    <Badge>{t(`m51.assignmentStatus.${camel(row.status)}`)}</Badge>
                    {request.status !== "cancelled" && (
                      <AssignmentActions
                        assignment={row}
                        mode="own"
                        queued={queued?.has(row.id) ?? false}
                        doneReady={queued !== null}
                        markDone={(id) => markDone.mutateAsync({ coverAssignmentId: id })}
                      />
                    )}
                  </li>
                ))}
              </ul>
            ),
          },
          ...(manager
            ? [
                {
                  value: "loads",
                  label: t("m51.tab.loads"),
                  content: <LoadsTab date={date || today} />,
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}

export default CoverPage;
