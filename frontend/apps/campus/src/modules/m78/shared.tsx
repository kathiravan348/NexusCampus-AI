import type { Website } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useRuntime } from "../../app/TenantRuntime";

export const KIND_KEY = {
  standard: "m78.pageKind.standard",
  admissions_landing: "m78.pageKind.admissions",
  news: "m78.pageKind.news",
} as const satisfies Readonly<Record<Website.Page["kind"], string>>;

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

/** Times and numbers as the institution writes them; `Intl` does not know the pseudo-locale. */
export function useFormats() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return {
    time: (value: string) => formatDateTime(value, { locale: safe, timeZone }),
    number: (value: number) => formatNumber(value, safe),
  };
}

/** Says so when the list is longer than the one page that was loaded. */
export function MoreRows({
  page,
}: {
  readonly page: { readonly items: readonly unknown[]; readonly total: number };
}) {
  const t = useText();
  const { number } = useFormats();
  if (page.total <= page.items.length) return null;
  return (
    <p role="status" className="text-body-sm text-text-secondary">
      {t("m78.list.truncated", { shown: number(page.items.length), total: number(page.total) })}
    </p>
  );
}

/** The name of a language in the reader's own language, or its code when it has none. */
export function useLanguageName() {
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (code: string) => {
    try {
      return new Intl.DisplayNames([safe], { type: "language" }).of(code) ?? code;
    } catch {
      return code;
    }
  };
}
