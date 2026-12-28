import { formatDate, formatMoney, formatNumber, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { useMemo } from "react";
import { useControlRuntime } from "./ControlRuntime";

/** Formatters in the staff member's language (dates, numbers, money via `@nexus/i18n`, AGENTS §6). */
export function useControlFormat() {
  const { locale } = useControlRuntime();
  return useMemo(() => {
    const intl = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
    // Rupees are read in lakhs and crores in every language: ₹21,46,186 and not ₹2,146,186.
    const rupees = intl === "en" ? "en-IN" : intl;
    return {
      date: (value: string) => formatDate(value, { locale: intl, dateStyle: "medium" }),
      number: (value: number) => formatNumber(value, intl),
      money: (minor: number, currency: string) =>
        formatMoney(minor, currency, currency === "INR" ? rupees : intl),
      /** A `YYYY-MM` month as "September 2026" in the staff member's language. */
      month: (value: string) =>
        new Intl.DateTimeFormat(intl, { month: "long", year: "numeric", timeZone: "UTC" }).format(
          new Date(`${value}-01T00:00:00Z`),
        ),
      /** Country name in the staff member's language (CLDR data, not app text). */
      country: (code: string) => {
        try {
          return new Intl.DisplayNames([intl], { type: "region" }).of(code) ?? code;
        } catch {
          return code;
        }
      },
    };
  }, [locale]);
}
