import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useMaintenancePlans } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useId } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

export function PlansTab({ roomNames }: { readonly roomNames: ReadonlyMap<string, string> }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const headingId = useId();
  const plans = useMaintenancePlans();

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m59.plans.title")}
      </h2>
      {!plans.data || readFailed(plans) ? (
        <TimeQueryState query={plans} />
      ) : plans.data.items.length === 0 ? (
        <EmptyState title={t("m59.plans.empty")} />
      ) : (
        <ul aria-labelledby={headingId} className="space-y-3">
          {plans.data.items.map((plan) => (
            <li
              key={plan.id}
              className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 break-words font-semibold text-text-primary">
                  {plan.title}
                </h3>
                <Badge tone={plan.active ? "success" : "neutral"}>
                  {t(plan.active ? "m59.planStatus.active" : "m59.planStatus.inactive")}
                </Badge>
              </div>
              <div className="space-y-1 break-words text-body-sm text-text-secondary">
                <p>
                  {plan.roomId === null
                    ? t("m59.plans.asset")
                    : (roomNames.get(plan.roomId) ?? t("m59.room.unknown"))}
                </p>
                <p>
                  {plan.everyDays === 1
                    ? t("m59.plans.daily")
                    : t("m59.plans.interval", { days: formatNumber(plan.everyDays, safeLocale) })}
                </p>
                <p>{t("m59.plans.nextDue", { date: calendarDate(plan.nextDueOn) })}</p>
                <p>
                  {plan.lastDoneOn === null
                    ? t("m59.plans.neverDone")
                    : t("m59.plans.lastDone", { date: calendarDate(plan.lastDoneOn) })}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
