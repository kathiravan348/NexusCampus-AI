import type { GuidanceSession } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useGuidanceSessions } from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./DrivesTab";

/**
 * Career guidance sessions (M67, `m67.placement.read`).
 * Renders rows strictly as the server scopes them (newest first); notes are sealed behind
 * a "Show notes" disclosure and mounted only when opened (V-7).
 */
export function GuidanceTab() {
  const t = useText();
  const [openSessionId, setOpenSessionId] = useState<string | null>(null);
  const sessions = useGuidanceSessions();
  const staffName = useStaffName();

  const sorted = useMemo(
    () =>
      sessions.data
        ? [...sessions.data.items].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
        : null,
    [sessions.data],
  );

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m67.tab.guidance")}</h2>
      {!sorted ? (
        <TimeQueryState query={sessions} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("m67.guidance.empty")} />
      ) : (
        <ul aria-label={t("m67.tab.guidance")} className="space-y-3">
          {sorted.map((session) => {
            const open = openSessionId === session.id;
            return (
              <GuidanceSessionCard
                key={session.id}
                session={session}
                counsellorName={staffName(session.counsellorStaffProfileId)}
                open={open}
                onToggle={() => setOpenSessionId(open ? null : session.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function GuidanceSessionCard({
  session,
  counsellorName,
  open,
  onToggle,
}: {
  readonly session: GuidanceSession;
  readonly counsellorName: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", session.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold text-text-primary">{session.topic}</h3>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{learnerName}</span>
            <span>{t("m67.guidance.counsellor", { name: counsellorName })}</span>
            <span>{formatDateTime(session.at, { locale: safeLocale, timeZone })}</span>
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
          {t(open ? "m67.guidance.hideNotes" : "m67.guidance.showNotes")}
        </Button>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m67.guidance.nextStep", { step: session.nextStep ?? t("m67.common.none") })}
      </p>
      {open && (
        <div className="space-y-1 border-t border-border-default pt-2 text-body-sm">
          <p className="font-medium text-text-secondary">{t("m67.guidance.notesLabel")}</p>
          <p className="text-text-primary">{session.notes ?? t("m67.common.none")}</p>
        </div>
      )}
    </li>
  );
}
