import { formatMoney, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCatalogueCourses, useSessionPacks } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";

const STATUS_TONE = { draft: "neutral", active: "success", retired: "warning" } as const;

/** Every rolling course with its delivery, length, ages and status, and the session packs sold for it. */
export function CourseCatalogue() {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const courses = useCatalogueCourses();
  const packs = useSessionPacks();

  if (readFailed(courses) || readFailed(packs))
    return (
      <LoadState
        retry={() => {
          void courses.refetch();
          void packs.refetch();
        }}
      />
    );
  if (!courses.data || !packs.data) return <LoadState />;
  if (courses.data.items.length === 0) return <EmptyState title={t("m41.courses.empty")} />;

  const ages = (min: number | null, max: number | null) =>
    min === null && max === null
      ? t("m41.courses.allAges")
      : max === null
        ? t("m41.courses.agesFrom", { min: formatNumber(min ?? 0, safe) })
        : t("m41.courses.ages", {
            min: formatNumber(min ?? 0, safe),
            max: formatNumber(max, safe),
          });

  return (
    <ul aria-label={t("m41.courses.label")} className="space-y-3">
      {courses.data.items.map((course) => {
        const own = packs.data.items.filter((pack) => pack.courseId === course.id);
        return (
          <li
            key={course.id}
            className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
          >
            <div className="space-y-1">
              <h2 className="break-words font-semibold">{course.name}</h2>
              <p className="break-words text-body-sm text-text-secondary">
                {t("m41.courses.meta", {
                  code: course.code,
                  mode: t(`m41.deliveryMode.${camel(course.deliveryMode)}`),
                  minutes: course.sessionMinutes,
                })}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[course.status]}>
                  {t(`m41.courseStatus.${course.status}`)}
                </Badge>
                <span className="text-body-sm text-text-secondary">
                  {ages(course.ageMin, course.ageMax)}
                </span>
              </div>
            </div>
            {own.length === 0 ? (
              <p className="text-body-sm text-text-secondary">{t("m41.packs.empty")}</p>
            ) : (
              <ul aria-label={t("m41.packs.label")} className="space-y-2">
                {own.map((pack) => (
                  <li key={pack.id} className="space-y-1 rounded-md bg-bg-raised p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words font-semibold">{pack.name}</span>
                      {pack.trial && <Badge tone="info">{t("m41.packs.trial")}</Badge>}
                      {!pack.active && <Badge tone="neutral">{t("m41.packs.notOnSale")}</Badge>}
                    </div>
                    <p className="text-body-sm">
                      {t("m41.packs.meta", {
                        sessions: pack.sessions,
                        days: pack.validityDays,
                        price: formatMoney(pack.price, pack.currency, safe),
                      })}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
