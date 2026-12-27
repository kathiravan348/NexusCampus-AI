import type { CounsellingMode, CounsellingSession } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useCounsellingSessions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { AddSessionModal, EditSessionModal } from "./CounsellingForms";
import { card } from "./PointsTab";

const MODE_TONE: Readonly<Record<CounsellingMode, "info" | "neutral">> = {
  in_person: "info",
  online: "neutral",
  phone: "neutral",
};

/** Counselling sessions (M62, `m62.counselling.manage`): sealed notes stay in expandable detail. */
export function CounsellingTab() {
  const t = useText();
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState();
  const sessions = useCounsellingSessions(pageOf(paging));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m62.tab.counselling")}</h2>
        <AddSessionModal onNotice={setNotice} />
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      {!sessions.data ? (
        <TimeQueryState query={sessions} />
      ) : sessions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m62.tab.counselling")} className="grid gap-2 sm:grid-cols-2">
          {sessions.data.items.map((session) => (
            <SessionCard key={session.id} session={session} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={sessions.data} loading={sessions.isPlaceholderData} />
    </section>
  );
}

function SessionCard({
  session,
  onNotice,
}: {
  readonly session: CounsellingSession;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const date = useCalendarDate();
  const learner = usePatientName("learner", session.learnerId);
  const [expanded, setExpanded] = useState(false);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{learner}</h3>
        <Badge tone={MODE_TONE[session.mode]}>
          {t(`m62.counselling.mode.${camel(session.mode)}`)}
        </Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m62.counselling.startsAt", {
          time: formatDateTime(session.startsAt, { locale: safeLocale, timeZone }),
        })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m62.counselling.duration", { minutes: session.durationMinutes })}
      </p>
      {session.followUpOn && (
        <p className="text-body-sm text-text-secondary">
          {t("m62.counselling.followUpOn", { date: date(session.followUpOn) })}
        </p>
      )}
      <div className="pt-1">
        {session.notes === null ? (
          <p className="text-body-sm text-text-secondary">{t("m62.counselling.noNotes")}</p>
        ) : (
          <>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((prev) => !prev)}
              className="min-h-11 rounded-md px-2 text-start text-body-sm font-medium text-brand-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
            >
              {expanded ? t("m62.counselling.hideNotes") : t("m62.counselling.showNotes")}
            </button>
            {expanded && (
              <p className="mt-1 rounded-md bg-bg-raised p-2 text-body-sm text-text-primary">
                {session.notes}
              </p>
            )}
          </>
        )}
      </div>
      <div className="pt-1">
        <EditSessionModal session={session} onNotice={onNotice} />
      </div>
    </li>
  );
}
