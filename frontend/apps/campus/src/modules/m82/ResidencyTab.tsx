import type { Trust } from "@nexus/contracts";
import { formatDateTime, useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useResidencyReport, useSubProcessors } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, countryName, REGION_KEY, useTenantFormat } from "./shared";

const STORE_KEY = {
  database: "m82.store.database",
  object_storage: "m82.store.objectStorage",
  backup: "m82.store.backup",
  search: "m82.store.search",
  cache: "m82.store.cache",
  logs: "m82.store.logs",
} as const satisfies Readonly<Record<Trust.ResidencyStore["kind"], MessageKey>>;

/** The viewer's own institution only. Mounted only with `m82.residency.read` (D240). */
export function ResidencyTab() {
  const t = useText();
  const format = useTenantFormat();
  const query = useResidencyReport();
  const companies = useSubProcessors();
  const report = query.data;
  const names = report?.subProcessorIds
    .map((id) => companies.data?.items.find((row) => row.id === id)?.name)
    .filter((name) => name !== undefined);
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m82.tab.residency")}</h2>
      {query.error instanceof ApiRequestError && query.error.status === 404 ? (
        <EmptyState
          title={t("m82.residency.none.title")}
          description={t("m82.residency.none.body")}
        />
      ) : !report ? (
        <TimeQueryState query={query} />
      ) : (
        <>
          <p>{t("m82.residency.home", { region: t(REGION_KEY[report.homeRegion]) })}</p>
          <p className="font-semibold">
            {t(report.outsideHomeRegion ? "m82.residency.someOutside" : "m82.residency.allInside")}
          </p>
          <ul aria-label={t("m82.tab.residency")} className="grid gap-3 md:grid-cols-2">
            {report.stores.map((store) => (
              <li key={`${store.kind}:${store.region}`} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{t(STORE_KEY[store.kind])}</h3>
                  {store.region !== report.homeRegion && (
                    <Badge tone="warning">{t("m82.residency.outside")}</Badge>
                  )}
                </div>
                <p>
                  {t(REGION_KEY[store.region])} · {countryName(store.country, format.locale)}
                </p>
                <p className="text-body-sm text-text-secondary">{t("m82.residency.encrypted")}</p>
              </li>
            ))}
          </ul>
          {names && names.length > 0 && (
            <p>{t("m82.residency.companies", { names: names.join(" · ") })}</p>
          )}
          <p className="text-body-sm text-text-secondary">
            {t("m82.status.checked", { time: formatDateTime(report.generatedAt, format) })}{" "}
            {t("m82.timeZone", { zone: format.timeZone })}
          </p>
        </>
      )}
    </section>
  );
}
