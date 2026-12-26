import { formatTime, isPseudoLocale, SOURCE_LOCALE } from "@nexus/i18n";
import { useRuntime } from "../../app/TenantRuntime";

/** Shows the clock time of an instant in the institution's time zone. */
export function useBusTime(): (value: string) => string {
  const { locale, timeZone } = useRuntime();
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (value) => formatTime(value, { locale: shown, timeZone });
}
