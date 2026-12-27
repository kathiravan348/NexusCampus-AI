import type { RegistrationWindow } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useElectiveRegistrations,
  useMe,
  useRegistrationWindows,
  useSubjectOfferingsByIds,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { usePlanLearnerName } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { RegistrationDecision } from "./RegistrationDecision";
import { useCredits, useSubjectName } from "./RequirementList";

const WINDOW_TONE = { draft: "neutral", open: "success", closed: "info" } as const;
const REQUEST_TONE = {
  submitted: "info",
  confirmed: "success",
  waitlisted: "warning",
  rejected: "danger",
  withdrawn: "neutral",
} as const;

function useTime() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (instant: string) => formatDateTime(instant, { locale: safe, timeZone });
}

/** Registrars with `m42.registration.decide` decide requests and review AI advice (NEX-292); a teacher only reads. */
export function useCanDecide(): boolean {
  return useMe().data?.permissions.includes("m42.registration.decide") ?? false;
}

/**
 * Elective requests of one window: learner, status, choices by priority, who decided and when. A registrar decides a
 * submitted or waitlisted request in an open or closed window, never in a draft one.
 */
function WindowRequests({ win }: { win: RegistrationWindow }) {
  const t = useText();
  const time = useTime();
  const requests = useElectiveRegistrations(null, win.id);
  const offerings = useSubjectOfferingsByIds(
    (requests.data?.items ?? []).flatMap((row) => row.choices.map((x) => x.subjectOfferingId)),
  );
  const subjectName = useSubjectName();
  const learnerName = usePlanLearnerName((requests.data?.items ?? []).map((row) => row.learnerId));
  const staffName = useStaffName();
  const canDecide = useCanDecide() && win.status !== "draft";
  const choiceName = (offeringId: string) => {
    const offering = offerings.data?.find((row) => row.id === offeringId);
    return offering ? subjectName(offering.subjectId) : t("m42.subjects.unknown");
  };

  if (!requests.data || readFailed(requests) || offerings.isLoading)
    return <LoadState {...(requests.isError && { retry: requests.refetch })} />;
  if (requests.data.items.length === 0) return <EmptyState title={t("m42.requests.empty")} />;
  return (
    <ul aria-label={t("m42.requests.label")} className="space-y-2">
      {requests.data.items.map((row, index) => (
        <li key={row.id} className="space-y-1 rounded-md border border-border-default p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="break-words font-semibold">{learnerName(row.learnerId, index)}</span>
            <Badge tone={REQUEST_TONE[row.status]}>{t(`m42.requestStatus.${row.status}`)}</Badge>
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m42.requests.submitted", { time: time(row.submittedAt) })}
          </p>
          <ol className="list-decimal ps-5 text-body-sm">
            {[...row.choices]
              .sort((a, b) => a.priority - b.priority)
              .map((choice) => (
                <li key={choice.subjectOfferingId} className="break-words">
                  {choiceName(choice.subjectOfferingId)}
                </li>
              ))}
          </ol>
          {row.decidedByStaffProfileId && row.decidedAt && (
            <p className="text-body-sm text-text-secondary">
              {t("m42.requests.decided", {
                person: staffName(row.decidedByStaffProfileId),
                time: time(row.decidedAt),
              })}
            </p>
          )}
          {canDecide && (row.status === "submitted" || row.status === "waitlisted") && (
            <RegistrationDecision registration={row} />
          )}
        </li>
      ))}
    </ul>
  );
}

/** Registration windows (dates in the institution's time zone, credit range, status) and their requests. */
export function RegistrationWindows() {
  const t = useText();
  const time = useTime();
  const credits = useCredits();
  const windows = useRegistrationWindows();
  const [open, setOpen] = useState<RegistrationWindow | null>(null);

  if (open)
    return (
      <div className="space-y-4">
        <Button variant="secondary" className="min-h-11" onClick={() => setOpen(null)}>
          {t("m42.windows.back")}
        </Button>
        <h2 className="text-section-title font-semibold">
          {t("m42.windows.dates", { opens: time(open.opensAt), closes: time(open.closesAt) })}
        </h2>
        <WindowRequests win={open} />
      </div>
    );
  if (!windows.data || readFailed(windows))
    return <LoadState {...(windows.isError && { retry: windows.refetch })} />;
  if (windows.data.items.length === 0) return <EmptyState title={t("m42.windows.empty")} />;

  return (
    <ul aria-label={t("m42.windows.label")} className="space-y-3">
      {windows.data.items.map((row) => (
        <li
          key={row.id}
          className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0 space-y-1">
            <h2 id={`m42-window-${row.id}`} className="break-words font-semibold">
              {t("m42.windows.dates", { opens: time(row.opensAt), closes: time(row.closesAt) })}
            </h2>
            <p className="text-body-sm text-text-secondary">
              {t("m42.windows.credits", {
                min: credits(row.minCredits),
                max: credits(row.maxCredits),
              })}
            </p>
            <Badge tone={WINDOW_TONE[row.status]}>{t(`m42.windowStatus.${row.status}`)}</Badge>
          </div>
          <Button
            variant="secondary"
            className="min-h-11 shrink-0"
            aria-describedby={`m42-window-${row.id}`}
            onClick={() => setOpen(row)}
          >
            {t("m42.windows.open")}
          </Button>
        </li>
      ))}
    </ul>
  );
}
