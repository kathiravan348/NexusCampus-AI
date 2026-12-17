import { MealPlanSchema, type MealPlan } from "@nexus/contracts";
import { formatDate, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useMealPlans } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./MenusTab";

type MealPlanStatus = MealPlan["status"];

const STATUS_TONE: Readonly<Record<MealPlanStatus, "success" | "warning" | "neutral">> = {
  active: "success",
  paused: "warning",
  ended: "neutral",
};

/** Learner meal plans list (M54, `m54.preorder.create` or `m54.menu.manage`). */
export function MealPlansTab() {
  const t = useText();
  const [status, setStatus] = useState<MealPlanStatus | "">("");
  const plans = useMealPlans(status === "" ? {} : { status });

  const options = [
    { value: "", label: t("m54.filter.allStatuses") },
    ...MealPlanSchema.shape.status.options.map((value) => ({
      value,
      label: t(`m54.mealPlan.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m54.tab.mealPlans")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m54.filter.status")}
          options={options}
          value={status}
          onChange={(event) => setStatus(event.target.value as MealPlanStatus | "")}
        />
      </div>
      {!plans.data ? (
        <TimeQueryState query={plans} />
      ) : plans.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m54.tab.mealPlans")} className="grid gap-2 sm:grid-cols-2">
          {plans.data.items.map((plan) => (
            <MealPlanRow key={plan.id} plan={plan} />
          ))}
        </ul>
      )}
    </section>
  );
}

function MealPlanRow({ plan }: { readonly plan: MealPlan }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learner = usePatientName("learner", plan.learnerId);
  const services = plan.services.map((service) => t(`m54.service.${camel(service)}`)).join(", ");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{learner}</h3>
        <Badge tone={STATUS_TONE[plan.status]}>
          {t(`m54.mealPlan.status.${camel(plan.status)}`)}
        </Badge>
      </div>
      <p className="text-body-sm font-medium text-text-primary">{plan.name}</p>
      <p className="text-body-sm text-text-secondary">{t("m54.mealPlan.services", { services })}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m54.mealPlan.dates", {
          start: formatDate(plan.startsOn, { locale: safeLocale, timeZone }),
          end: formatDate(plan.endsOn, { locale: safeLocale, timeZone }),
        })}
      </p>
      <p className="text-body-sm font-medium text-text-primary">
        {formatMoney(plan.price, plan.currency, safeLocale)}
      </p>
    </li>
  );
}
