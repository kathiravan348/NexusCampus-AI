import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useBusMessages } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
export function FamilyMessages() {
  const t = useText(),
    online = useOnline();
  const { locale, timeZone } = useRuntime();
  const [page, setPage] = useState(1);
  const query = useBusMessages(online, page);
  if (!online) return <p role="status">{t("common.offline")}</p>;
  if (query.isError) return <p role="alert">{t("common.error")}</p>;
  if (!query.data || !query.isFetchedAfterMount) return <p role="status">{t("common.loading")}</p>;
  const { items, total, pageSize } = query.data;
  return (
    <section className="space-y-3">
      <h3 className="font-semibold">{t("m52.family.title")}</h3>
      {items.length === 0 ? (
        <p>{t("common.empty")}</p>
      ) : (
        <ol aria-live="polite" className="space-y-3">
          {items.map((row) => (
            <li key={row.id} className="flex flex-wrap gap-2">
              <strong className="break-words">{row.name}</strong>
              <span>{t(`m52.family.${row.event}`)}</span>
              <time dateTime={row.at}>
                {formatDateTime(row.at, {
                  locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
                  timeZone,
                })}
              </time>
            </li>
          ))}
        </ol>
      )}
      {page > 1 && <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>}
      {page * pageSize < total && (
        <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
      )}
    </section>
  );
}
