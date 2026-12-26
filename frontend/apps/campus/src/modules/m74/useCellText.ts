import type { ReportCell, ReportPeriod, ReportResult } from "@nexus/contracts";
import { formatDate, formatDateTime, formatMoney, formatNumber, useText } from "@nexus/i18n";
import { useFormatLocale } from "./shared";

export const isNumber = (type: string) => type === "integer" || type === "minor_units";

/** Writes one cell of a report in the language, currency and time zone of the reader. */
export function useCellText(columns: ReportResult["columns"], by: ReportPeriod = "day") {
  const t = useText();
  const { locale, timeZone } = useFormatLocale();
  const currencyAt = columns.findIndex((column) => column.field === "currency");
  return (cell: ReportCell, at: number, row: readonly ReportCell[]): string => {
    const { type = "string", field = "" } = columns[at] ?? {};
    if (cell === null) return "–";
    if (typeof cell === "boolean") return t(cell ? "m74.result.yes" : "m74.result.no");
    if (typeof cell === "number") {
      if (type !== "minor_units") return formatNumber(cell, locale);
      const currency = row[currencyAt];
      return typeof currency === "string"
        ? formatMoney(cell, currency, locale)
        : t("m74.value.minorUnits", { value: formatNumber(cell, locale) });
    }
    if (type === "datetime") return formatDateTime(cell, { locale, timeZone });
    if (type !== "date") return cell;
    if (field === "date" && by === "month") {
      return new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
        calendar: "gregory",
      }).format(new Date(cell));
    }
    const date = formatDate(cell, { locale });
    return field === "date" && by === "week" ? t("m74.view.weekOf", { date }) : date;
  };
}
