import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useCatalogueCourses,
  useLevelExams,
  usePackPurchases,
  usePracticeFeedback,
  useSessionPacks,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LearnerPicker, LoadState, readFailed } from "../m35/MasteryList";
import { useCalendarDate } from "../m38/SupportPlanList";
import { PackPurchaseForm } from "./PackPurchaseForm";
import { useCanBook } from "./SessionBookings";

const card = "space-y-1 rounded-md border border-border-default p-3";
const PURCHASE_TONE = {
  active: "success",
  exhausted: "neutral",
  expired: "warning",
  refunded: "neutral",
} as const;
const RESULT_TONE = {
  pending: "neutral",
  pass: "success",
  merit: "success",
  distinction: "success",
  fail: "danger",
} as const;

/** Booking staff record a learner's pack above the history (NEX-309). */
export function LearnerPacks() {
  const canBook = useCanBook();
  return (
    <div className="space-y-6">
      {canBook && <PackPurchaseForm />}
      <PackHistory />
    </div>
  );
}

/** One learner's session packs, level exams and AI practice feedback (a teacher shares it, A-4). */
function PackHistory() {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const day = useCalendarDate();
  const purchases = usePackPurchases();
  const exams = useLevelExams();
  const feedback = usePracticeFeedback();
  const packs = useSessionPacks();
  const courses = useCatalogueCourses();
  const queries = [purchases, exams, feedback];

  if (queries.some(readFailed))
    return <LoadState retry={() => queries.forEach((query) => void query.refetch())} />;
  if (!purchases.data || !exams.data || !feedback.data) return <LoadState />;
  const ids = [
    ...new Set(
      [...purchases.data.items, ...exams.data.items, ...feedback.data.items].map(
        (row) => row.learnerId,
      ),
    ),
  ];
  if (ids.length === 0) return <EmptyState title={t("m41.learners.empty")} />;
  const packName = (id: string) =>
    packs.data?.items.find((row) => row.id === id)?.name ?? t("m41.learners.unknownPack");
  const courseName = (id: string) =>
    courses.data?.items.find((row) => row.id === id)?.name ?? t("m41.sessions.unknownCourse");

  return (
    <LearnerPicker ids={ids}>
      {(learnerId) => {
        const own = <T extends { learnerId: string }>(rows: readonly T[]) =>
          rows.filter((row) => row.learnerId === learnerId);
        const ownPurchases = own(purchases.data.items);
        const ownExams = own(exams.data.items);
        const ownFeedback = own(feedback.data.items);
        return (
          <div className="space-y-6">
            <section className="space-y-2">
              <h2 className="text-section-title font-semibold">{t("m41.purchases.title")}</h2>
              {ownPurchases.length === 0 && <p>{t("m41.purchases.empty")}</p>}
              {ownPurchases.map((row) => (
                <article key={row.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-words font-semibold">{packName(row.packId)}</span>
                    <Badge tone={PURCHASE_TONE[row.status]}>
                      {t(`m41.purchaseStatus.${row.status}`)}
                    </Badge>
                  </div>
                  <p>
                    {t("m41.purchases.used", { used: row.sessionsUsed, total: row.sessionsTotal })}
                  </p>
                  <p className="text-body-sm text-text-secondary">
                    {t("m41.purchases.expires", { date: day(row.expiresOn) })}
                  </p>
                </article>
              ))}
            </section>
            <section className="space-y-2">
              <h2 className="text-section-title font-semibold">{t("m41.exams.title")}</h2>
              {ownExams.length === 0 && <p>{t("m41.exams.empty")}</p>}
              {ownExams.map((row) => (
                <article key={row.id} className={card}>
                  <p className="break-words font-semibold">
                    {t("m41.exams.level", { course: courseName(row.courseId), level: row.level })}
                  </p>
                  <p className="text-body-sm text-text-secondary">
                    {t("m41.exams.meta", {
                      date: day(row.examDate),
                      board: row.externalBoard ?? t("m41.exams.internal"),
                    })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone={RESULT_TONE[row.result]}>
                      {t(`m41.examResult.${row.result}`)}
                    </Badge>
                    {row.credentialId && <Badge tone="info">{t("m41.exams.credential")}</Badge>}
                  </div>
                </article>
              ))}
            </section>
            <section className="space-y-2">
              <h2 className="text-section-title font-semibold">{t("m41.feedback.title")}</h2>
              {ownFeedback.length === 0 && <p>{t("m41.feedback.empty")}</p>}
              {ownFeedback.map((row) => (
                <article key={row.id} className={card}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{t("m41.feedback.ai")}</Badge>
                    <span className="break-words font-semibold">{courseName(row.courseId)}</span>
                  </div>
                  <p className="text-body-sm text-text-secondary">
                    {row.sharedAt
                      ? t("m41.feedback.shared", {
                          date: formatDate(row.sharedAt, { locale: safe, timeZone }),
                        })
                      : t("m41.feedback.draft")}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{row.feedback}</p>
                  {row.focusPoints.length > 0 && (
                    <div className="text-body-sm">
                      <p className="font-semibold">{t("m41.feedback.focus")}</p>
                      <ul className="list-disc ps-5">
                        {row.focusPoints.map((point) => (
                          <li key={point}>{point}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              ))}
            </section>
          </div>
        );
      }}
    </LearnerPicker>
  );
}
