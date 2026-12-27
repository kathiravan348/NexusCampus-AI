import type {
  SportTeam,
  TrainingAttendance,
  TrainingAttendanceStatus,
  TrainingSession,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useSportTeams, useTrainingAttendance, useTrainingSessions } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { AttendanceForm } from "./AttendanceForm";
import { card } from "./TeamsTab";
import { TrainingSessionDialog } from "./TrainingSessionDialog";

const ATTENDANCE_TONE: Readonly<
  Record<TrainingAttendanceStatus, "success" | "danger" | "info" | "warning">
> = {
  present: "success",
  absent: "danger",
  excused: "info",
  injured: "warning",
};

/**
 * Training sessions and append-only pitch-side attendance (M65, `m65.sports.read`).
 * Attendance loads only when a session is opened; superseded marks remain visible under "Earlier marks".
 */
export function TrainingTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [teamId, setTeamId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const teams = useSportTeams(canManage ? {} : { active: true });
  const sessionsFilter = {
    ...(teamId === "" ? {} : { teamId }),
    ...(from === "" ? {} : { from }),
    ...(to === "" ? {} : { to }),
  };
  const paging = usePageState(JSON.stringify(sessionsFilter));
  const sessions = useTrainingSessions({ ...sessionsFilter, ...pageOf(paging) });
  const staffName = useStaffName();

  const teamById = useMemo(
    () => new Map((teams.data?.items ?? []).map((team) => [team.id, team])),
    [teams.data],
  );

  const teamOptions = useMemo(() => {
    const sorted = [...(teams.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    return [
      { value: "", label: t("m65.filter.allTeams") },
      ...sorted.map((team) => ({ value: team.id, label: team.name })),
    ];
  }, [teams.data, t]);

  const sortedSessions = sessions.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m65.tab.training")}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <TrainingSessionDialog teams={teams.data?.items ?? []} onNotice={setNotice} />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m65.action.offline")}</p>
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
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m65.filter.team")}
            options={teamOptions}
            value={teamId}
            onChange={(event) => {
              setTeamId(event.target.value);
              setOpenSessionId(null);
            }}
          />
        </div>
        <div className="min-w-40 max-w-48 flex-1">
          <Input
            type="date"
            label={t("m65.filter.from")}
            value={from}
            onChange={(event) => {
              setFrom(event.target.value);
              setOpenSessionId(null);
            }}
          />
        </div>
        <div className="min-w-40 max-w-48 flex-1">
          <Input
            type="date"
            label={t("m65.filter.to")}
            value={to}
            onChange={(event) => {
              setTo(event.target.value);
              setOpenSessionId(null);
            }}
          />
        </div>
      </div>
      {!sortedSessions ? (
        <TimeQueryState query={sessions} />
      ) : sortedSessions.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m65.tab.training")} className="space-y-3">
          {sortedSessions.map((session) => {
            const open = openSessionId === session.id;
            const team = teamById.get(session.teamId);
            return (
              <SessionCard
                key={session.id}
                session={session}
                team={team}
                teamName={team?.name ?? t("m65.common.unknownTeam")}
                coachName={staffName(session.coachStaffProfileId)}
                open={open}
                onToggle={() => setOpenSessionId(open ? null : session.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={sessions.data} loading={sessions.isPlaceholderData} />
    </section>
  );
}

function SessionCard({
  session,
  team,
  teamName,
  coachName,
  open,
  onToggle,
  onNotice,
}: {
  readonly session: TrainingSession;
  readonly team: SportTeam | undefined;
  readonly teamName: string;
  readonly coachName: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold text-text-primary">{teamName}</h3>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{formatDateTime(session.startsAt, { locale: safeLocale, timeZone })}</span>
            <span>{t("m65.training.duration", { minutes: session.durationMinutes })}</span>
            <span>{t("m65.training.coach", { name: coachName })}</span>
          </div>
          <p className="text-body-sm text-text-primary">{session.focus}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AttendanceForm session={session} team={team} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m65.training.hideAttendance" : "m65.training.showAttendance")}
          </Button>
        </div>
      </div>
      {open && <SessionAttendanceList sessionId={session.id} />}
    </li>
  );
}

function SessionAttendanceList({ sessionId }: { readonly sessionId: string }) {
  const t = useText();
  const attendance = useTrainingAttendance({ sessionId });

  const { latest, earlier } = useMemo(() => {
    const ordered = [...(attendance.data?.items ?? [])].sort(
      (a, b) => Date.parse(a.at) - Date.parse(b.at),
    );
    const latestByLearner = new Map<string, TrainingAttendance>();
    const superseded: TrainingAttendance[] = [];
    for (const mark of ordered) {
      const previous = latestByLearner.get(mark.learnerId);
      if (previous) superseded.push(previous);
      latestByLearner.set(mark.learnerId, mark);
    }
    return { latest: [...latestByLearner.values()], earlier: superseded };
  }, [attendance.data]);

  if (!attendance.data) return <TimeQueryState query={attendance} />;
  if (latest.length === 0) {
    return (
      <div className="border-t border-border-default pt-2">
        <EmptyState title={t("common.empty")} />
      </div>
    );
  }

  return (
    <div className="space-y-3 border-t border-border-default pt-2">
      <div className="space-y-2">
        <h4 className="text-body-sm font-medium text-text-primary">
          {t("m65.training.attendanceHeading")}
        </h4>
        <ul aria-label={t("m65.training.attendanceHeading")} className="space-y-2">
          {latest.map((mark) => (
            <AttendanceRow key={mark.id} mark={mark} />
          ))}
        </ul>
      </div>
      {earlier.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-body-sm font-medium text-text-secondary">
            {t("m65.training.earlierMarks")}
          </h4>
          <ul aria-label={t("m65.training.earlierMarks")} className="space-y-2">
            {earlier.map((mark) => (
              <AttendanceRow key={mark.id} mark={mark} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function AttendanceRow({ mark }: { readonly mark: TrainingAttendance }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", mark.learnerId);

  return (
    <li className="min-w-0 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-text-primary">{learnerName}</span>
          <Badge tone={ATTENDANCE_TONE[mark.status]}>
            {t(`m65.training.status.${camel(mark.status)}`)}
          </Badge>
        </div>
        <span className="text-text-secondary">
          {formatDateTime(mark.at, { locale: safeLocale, timeZone })}
        </span>
      </div>
    </li>
  );
}
