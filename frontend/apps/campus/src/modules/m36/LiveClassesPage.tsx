import { useText } from "@nexus/i18n";
import { ApiRequestError, useCourseSpaces, useMe } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { LoadState, readFailed } from "../m35/MasteryList";
import { LiveSessionList } from "./LiveSessionList";
import { LiveSessionView } from "./LiveSessionView";
import { ScheduleSessionForm } from "./ScheduleSessionForm";

export function LiveClassesPage() {
  const t = useText();
  const me = useMe();
  const spaces = useCourseSpaces();
  const [filter, setFilter] = useState("");
  const [sessionId, openSession] = useState<string | null>(null);
  const [scheduling, setScheduling] = useState(false);
  const catalogDenied = spaces.error instanceof ApiRequestError && spaces.error.status === 403;
  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  if (!catalogDenied && (!spaces.data || readFailed(spaces)))
    return <LoadState {...(spaces.isError && { retry: spaces.refetch })} />;
  const catalog = catalogDenied ? [] : (spaces.data?.items ?? []);
  const viewer = me.data;
  const today = new Date().toISOString().slice(0, 10);
  const activeStaff = viewer.roleProfiles.filter(
    (p) =>
      p.tenantId === viewer.user.tenantId &&
      p.kind === "staff" &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (!p.effectiveTo || p.effectiveTo >= today),
  );
  const host = viewer.permissions.includes("m36.live.host") && activeStaff.length > 0;
  const admin = host && viewer.permissions.includes("m30.course.manage");
  const teachable = catalog.filter(
    (s) => admin || activeStaff.some((p) => s.staffProfileIds.includes(p.id)),
  );
  const canSchedule = host && (admin || teachable.length > 0);
  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m36.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m36.page.intro")}</p>
      </header>
      {sessionId ? (
        <>
          <Button variant="secondary" onClick={() => openSession(null)}>
            {t("common.back")}
          </Button>
          <LiveSessionView
            key={sessionId}
            sessionId={sessionId}
            spaces={catalog}
            admin={admin}
            host={host}
            staffIds={viewer.roleProfiles
              .filter((p) => p.tenantId === viewer.user.tenantId && p.kind === "staff")
              .map((p) => p.id)}
            activeStaffIds={activeStaff.map((p) => p.id)}
            ownIds={viewer.roleProfiles
              .filter((p) => p.tenantId === viewer.user.tenantId)
              .map((p) => p.id)}
          />
        </>
      ) : scheduling && canSchedule && activeStaff[0] ? (
        <ScheduleSessionForm
          spaces={teachable}
          initialSpaceId={filter}
          admin={admin}
          staffId={activeStaff[0].id}
          onCancel={() => setScheduling(false)}
          onSaved={(id) => {
            setFilter(id ?? "");
            setScheduling(false);
          }}
        />
      ) : (
        <>
          {canSchedule && (
            <Button onClick={() => setScheduling(true)}>{t("m36.schedule.action")}</Button>
          )}
          <LiveSessionList
            spaces={catalog}
            filter={filter}
            onFilter={setFilter}
            onOpen={openSession}
          />
        </>
      )}
    </div>
  );
}

export default LiveClassesPage;
