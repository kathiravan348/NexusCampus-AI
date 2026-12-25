import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { ApiRequestError, useItemStatistics } from "@nexus/services";
import { Button, Card, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";

export interface ItemStatisticsProps {
  readonly testId: string;
}

const NUM_CELL = "py-2 pe-4 text-end text-number-sm tabular-nums text-text-primary";

export function ItemStatistics({ testId }: ItemStatisticsProps) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const stats = useItemStatistics(testId);

  if (
    stats.isError &&
    stats.error instanceof ApiRequestError &&
    (stats.error.status === 403 || stats.error.error.code === "forbidden")
  ) {
    return null;
  }

  const rows = stats.data?.items ?? [];

  return (
    <Card headingAs="h3" title={t("m33.stats.heading")}>
      {stats.isPending ? (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("common.loading")}
        </p>
      ) : stats.isError && !stats.data ? (
        <EmptyState
          tone="error"
          title={t("m33.stats.error")}
          action={<Button onClick={() => void stats.refetch()}>{t("common.retry")}</Button>}
        />
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m33.stats.empty")}</p>
      ) : (
        <div
          role="region"
          aria-label={t("m33.stats.caption")}
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access for scrollable table
          tabIndex={0}
          className="overflow-x-auto"
        >
          <table className="w-full border-collapse text-start text-body-sm">
            <caption className="caption-top pb-3 text-start text-body-sm text-text-secondary">
              {t("m33.stats.caption")}
            </caption>
            <thead>
              <tr className="border-b border-border-default text-text-secondary">
                <th scope="col" className="py-2 pe-4 text-start font-semibold">
                  {t("m33.stats.colItem")}
                </th>
                <th scope="col" className="py-2 pe-4 text-end font-semibold">
                  {t("m33.stats.colResponses")}
                </th>
                <th scope="col" className="py-2 pe-4 text-end font-semibold">
                  {t("m33.stats.colFacility")}
                </th>
                <th scope="col" className="py-2 text-end font-semibold">
                  {t("m33.stats.colDiscrimination")}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const facility = t("m33.view.percent", {
                  percent: formatNumber(row.facilityBps / 100, safeLocale, {
                    maximumFractionDigits: 2,
                  }),
                });
                const discrimination =
                  row.discrimination === null
                    ? t("m33.stats.notAvailable")
                    : formatNumber(row.discrimination === 0 ? 0 : row.discrimination, safeLocale, {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      });
                return (
                  <tr key={row.itemId} className="border-b border-border-default last:border-b-0">
                    <td className="break-all py-2 pe-4 font-mono text-text-primary">
                      {row.itemId}
                    </td>
                    <td className={NUM_CELL}>{formatNumber(row.responses, safeLocale)}</td>
                    <td className={NUM_CELL}>{facility}</td>
                    <td className="py-2 text-end text-number-sm tabular-nums text-text-primary">
                      {discrimination}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
