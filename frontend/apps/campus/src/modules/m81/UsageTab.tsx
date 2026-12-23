import type { EsgCategory, EsgResourceRecord } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEsgResourceRecords } from "@nexus/services";
import { EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { ACTIVITY_KEY, card, MoreRows, UNIT_KEY, useFormats, useInstitutionName } from "./shared";
import { AddUsage, RemoveUsage } from "./UsageActions";

const CATEGORIES = [
  ["energy", "m81.category.energy"],
  ["water", "m81.category.water"],
  ["waste", "m81.category.waste"],
  ["travel", "m81.category.travel"],
] as const satisfies readonly (readonly [EsgCategory, MessageKey])[];

const SOURCE_KEY = {
  meter: "m81.source.meter",
  manual: "m81.source.manual",
  import: "m81.source.import",
} as const satisfies Readonly<Record<EsgResourceRecord["source"], MessageKey>>;

/** Totals per period. Travel is a total from at least five people, never one person's trips (D216 rules 1 and 9). */
export function UsageTab() {
  const t = useText();
  const query = useEsgResourceRecords();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m81.tab.usage")}</h2>
      <AddUsage />
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m81.usage.empty")} />
      ) : (
        <>
          {CATEGORIES.map(([category, key]) => {
            const own = rows.filter((row) => row.category === category);
            return own.length === 0 ? null : (
              <section key={category} className="space-y-2">
                <h3 className="font-semibold text-text-primary">{t(key)}</h3>
                <ul aria-label={t(key)} className="space-y-3">
                  {own.map((row) => (
                    <UsageCard key={row.id} row={row} />
                  ))}
                </ul>
              </section>
            );
          })}
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}

function UsageCard({ row }: { readonly row: EsgResourceRecord }) {
  const t = useText();
  const { date, number } = useFormats();
  const institutionName = useInstitutionName();
  return (
    <li className={card}>
      <h4 className="font-semibold text-text-primary">
        {t(ACTIVITY_KEY[row.activity])}: {t(UNIT_KEY[row.unit], { value: number(row.quantity) })}
      </h4>
      <p>{institutionName(row.institutionId)}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m81.period", { from: date(row.periodStart), to: date(row.periodEnd) })}
      </p>
      <p className="text-body-sm text-text-secondary">{t(SOURCE_KEY[row.source])}</p>
      {row.facilityId !== null && <p>{t("m81.usage.oneFacility")}</p>}
      {row.participantCount !== null && (
        <p>{t("m81.usage.people", { people: number(row.participantCount) })}</p>
      )}
      <RemoveUsage row={row} />
    </li>
  );
}
