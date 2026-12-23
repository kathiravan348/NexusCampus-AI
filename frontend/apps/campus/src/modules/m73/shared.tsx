import type { RoyaltyBasis, SharedCatalogueStatus } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useTenant } from "@nexus/services";
import { useRuntime } from "../../app/TenantRuntime";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-4";

export const BASIS_KEY = {
  percent_of_fees: "m73.basis.percentOfFees",
  fixed_per_learner: "m73.basis.fixedPerLearner",
  fixed_monthly: "m73.basis.fixedMonthly",
} as const satisfies Readonly<Record<RoyaltyBasis, string>>;

export const ITEM_STATUS = {
  draft: { key: "m73.itemStatus.draft", tone: "neutral" },
  published: { key: "m73.itemStatus.published", tone: "success" },
  retired: { key: "m73.itemStatus.retired", tone: "warning" },
} as const satisfies Readonly<Record<SharedCatalogueStatus, object>>;

/** The locale for `Intl`: the pseudo-locale has no number or date formats. */
export function useFormatLocale() {
  const { locale, timeZone } = useRuntime();
  return { locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale, timeZone };
}

/** A language in the words of `locale`, or its code when the browser does not know it. */
export function languageName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Basis points as a percentage, e.g. 9700 → "97%". */
export function usePercent() {
  const t = useText();
  const { locale } = useFormatLocale();
  return (bps: number) =>
    t("m73.value.percent", {
      percent: formatNumber(bps / 100, locale, { maximumFractionDigits: 2 }),
    });
}

/** Names of the tenant's own institutions and campuses. */
export function useGroupNames() {
  const t = useText();
  const { data } = useTenant();
  return {
    group: data?.group?.name ?? t("m73.scope.group"),
    institution: (id: string) =>
      data?.institutions.find((row) => row.id === id)?.name ?? t("m73.scope.institution"),
    campus: (id: string) =>
      data?.campuses.find((row) => row.id === id)?.name ?? t("m73.scope.campus"),
  };
}

/** Says so when the list is longer than the one page that was loaded. */
export function MoreRows({
  page,
}: {
  readonly page: { readonly items: readonly unknown[]; readonly total: number };
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  if (page.total <= page.items.length) return null;
  return (
    <p role="status" className="text-body-sm text-text-secondary">
      {t("m73.list.truncated", {
        shown: formatNumber(page.items.length, locale),
        total: formatNumber(page.total, locale),
      })}
    </p>
  );
}
