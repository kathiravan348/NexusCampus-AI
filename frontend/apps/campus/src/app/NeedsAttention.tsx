import type { AttentionEntry } from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import { useAttention } from "@nexus/services";
import { AttentionList } from "@nexus/ui-core";
import { Link } from "react-router";
import { useRuntime } from "./TenantRuntime";

/** What waits for the signed-in staff member (NEX-852). Nothing for people without such work, e.g. families. */
export function NeedsAttention({ className }: { readonly className?: string }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const list = useAttention();
  if (list.data === undefined || list.data.checked.length === 0) return null;
  const shown = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  function reason({ late, oldestOn }: AttentionEntry) {
    if (oldestOn === null) return t("m28.attention.undated");
    const date = formatDate(oldestOn, { locale: shown });
    return late > 0 ? t("m28.attention.late", { late, date }) : t("m28.attention.due", { date });
  }

  const time = formatDateTime(list.data.generatedAt, { locale: shown, timeZone });
  return (
    <AttentionList
      className={className}
      title={t("m28.attention.title")}
      emptyText={t("m28.attention.empty")}
      items={list.data.entries.map((entry) => ({
        id: entry.code,
        title: (
          <Link
            to={entry.href}
            className="rounded-md text-brand-primary-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
          >
            {t(`m28.attention.kind.${entry.code}`)}
          </Link>
        ),
        reason: reason(entry),
        count: formatNumber(entry.count, shown),
        urgency: entry.urgency,
        urgencyText: t(`m28.attention.urgency.${entry.urgency}`),
      }))}
      updated={<time dateTime={list.data.generatedAt}>{t("m28.page.asOf", { time })}</time>}
      incomplete={list.isError ? t("m28.attention.failed") : undefined}
    />
  );
}
