import type { EsgUnit } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEsgEmissionFactors } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { AddFactor, RemoveFactor } from "./FactorActions";
import { ACTIVITY_KEY, card, MoreRows, useFormats } from "./shared";

const FACTOR_KEY = {
  kwh: "m81.factor.kwh",
  litres: "m81.factor.litres",
  kg: "m81.factor.kg",
  km: "m81.factor.km",
} as const satisfies Readonly<Record<EsgUnit, MessageKey>>;

/** What the reports calculate with: the platform's factors and the institution's own, which win (D247). */
export function FactorsTab() {
  const t = useText();
  const { date, exact } = useFormats();
  const query = useEsgEmissionFactors();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m81.tab.factors")}</h2>
      <p className="text-text-secondary">{t("m81.factor.intro")}</p>
      <AddFactor />
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m81.factor.empty")} />
      ) : (
        <>
          <ul aria-label={t("m81.tab.factors")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">
                    {t(ACTIVITY_KEY[row.activity])}
                  </h3>
                  {row.tenantId !== null && <Badge tone="info">{t("m81.factor.own")}</Badge>}
                </div>
                <p>{t(FACTOR_KEY[row.unit], { value: exact(row.kgCo2ePerUnit) })}</p>
                <p className="text-body-sm text-text-secondary">
                  {t("m81.factor.source", { source: row.sourceLabel })}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {row.validTo === null
                    ? t("m81.factor.from", { from: date(row.validFrom) })
                    : t("m81.period", { from: date(row.validFrom), to: date(row.validTo) })}
                </p>
                <RemoveFactor row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
