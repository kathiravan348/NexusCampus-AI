import { isPseudoLocale, SOURCE_LOCALE, type MessageKey } from "@nexus/i18n";
import { useRuntime } from "../../app/TenantRuntime";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

/** How dates and names are written: the institution's settings in the app, UTC on the public page. */
export interface TrustFormat {
  readonly locale: string;
  readonly timeZone: string;
}

/** The institution's format; `Intl` does not know the pseudo-locale. */
export function useTenantFormat(): TrustFormat {
  const { locale, timeZone } = useRuntime();
  return { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
}

export const REGION_KEY = {
  in: "m01.region.in",
  eu: "m01.region.eu",
  us: "m01.region.us",
  me: "m01.region.me",
  apac: "m01.region.apac",
} as const satisfies Readonly<Record<string, MessageKey>>;

export function countryName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Today's date in UTC, to compare with calendar dates. */
export const todayUtc = () => new Date().toISOString().slice(0, 10);
