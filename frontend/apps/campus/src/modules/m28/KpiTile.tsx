import type { Kpi } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isKnownMessageKey,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import { FigureCard } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";

function formatValue(kpi: Kpi, locale: string, t: ReturnType<typeof useText>) {
  switch (kpi.unit) {
    case "count":
      return formatNumber(kpi.value, locale);
    case "percent":
      return t("m28.unit.percent", { value: formatNumber(kpi.value, locale) });
    case "minor_units":
      return kpi.currency === null ? null : formatMoney(kpi.value, kpi.currency, locale);
    case "days":
      return t("m28.unit.days", { value: kpi.value });
  }
}

export function KpiTile({ kpi }: { readonly kpi: Kpi }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const displayLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = formatDateTime(kpi.asOf, { locale: displayLocale, timeZone });

  return (
    <li className="min-w-0">
      <FigureCard
        headingAs="h3"
        label={isKnownMessageKey(kpi.labelKey) ? t(kpi.labelKey) : t("m28.page.unknownKpi")}
        value={formatValue(kpi, displayLocale, t)}
        change={kpi.trend ? { direction: kpi.trend, text: t(`m28.trend.${kpi.trend}`) } : undefined}
        updated={<time dateTime={kpi.asOf}>{t("m28.page.asOf", { time })}</time>}
      />
    </li>
  );
}
