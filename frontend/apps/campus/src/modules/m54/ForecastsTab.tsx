import {
  ForecastDecisionSchema,
  type DailyMenu,
  type DemandForecast,
  type ForecastDecision,
} from "@nexus/contracts";
import { formatDate, formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useDailyMenus, useDemandForecasts, useMenuItems } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./MenusTab";

const DECISION_TONE: Readonly<Record<ForecastDecision, "neutral" | "success" | "info" | "danger">> =
  {
    pending: "neutral",
    accepted: "success",
    edited: "info",
    rejected: "danger",
  };

/** AI demand and waste forecasts (M54, `m54.menu.manage` only; read only — decision controls come with NEX-577). */
export function ForecastsTab() {
  const t = useText();
  const [decision, setDecision] = useState<ForecastDecision | "">("");
  const forecasts = useDemandForecasts(decision === "" ? {} : { decision });
  const menus = useDailyMenus();
  const menuItems = useMenuItems();

  const menuById = useMemo(() => {
    const map = new Map<string, DailyMenu>();
    for (const menu of menus.data?.items ?? []) {
      map.set(menu.id, menu);
    }
    return map;
  }, [menus.data]);

  const itemNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of menuItems.data?.items ?? []) {
      map.set(item.id, item.name);
    }
    return map;
  }, [menuItems.data]);

  const options = [
    { value: "", label: t("m54.filter.allDecisions") },
    ...ForecastDecisionSchema.options.map((value) => ({
      value,
      label: t(`m54.forecast.decision.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m54.tab.forecasts")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m54.filter.decision")}
          options={options}
          value={decision}
          onChange={(event) => setDecision(event.target.value as ForecastDecision | "")}
        />
      </div>
      {!forecasts.data ? (
        <TimeQueryState query={forecasts} />
      ) : forecasts.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m54.tab.forecasts")} className="space-y-3">
          {forecasts.data.items.map((forecast) => (
            <ForecastCard
              key={forecast.id}
              forecast={forecast}
              menu={menuById.get(forecast.dailyMenuId) ?? null}
              itemNameById={itemNameById}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ForecastCard({
  forecast,
  menu,
  itemNameById,
}: {
  readonly forecast: DemandForecast;
  readonly menu: DailyMenu | null;
  readonly itemNameById: ReadonlyMap<string, string>;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="brand">{t("m54.forecast.aiLabel")}</Badge>
        <Badge tone={DECISION_TONE[forecast.decision]}>
          {t(`m54.forecast.decision.${camel(forecast.decision)}`)}
        </Badge>
      </div>
      <h3 className="font-semibold text-text-primary">
        {menu !== null
          ? t("m54.preorder.menu", {
              date: formatDate(menu.date, { locale: safeLocale, timeZone }),
              service: t(`m54.service.${camel(menu.service)}`),
            })
          : t("m54.preorder.menuUnavailable")}
      </h3>
      <ul className="space-y-1 text-body-sm text-text-primary">
        {forecast.lines.map((line) => (
          <li key={line.itemId} className="flex flex-wrap justify-between gap-2">
            <span>{itemNameById.get(line.itemId) ?? t("m54.preorder.unknownItem")}</span>
            <span className="font-medium">
              {t("m54.forecast.portions", { count: line.expectedPortions })}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-body-sm text-text-secondary">
        {t("m54.forecast.expectedWaste", { count: forecast.expectedWastePortions })}
      </p>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m54.forecast.reasons")}</p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {forecast.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {forecast.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m54.forecast.decidedAt", {
            time: formatDateTime(forecast.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
    </li>
  );
}
