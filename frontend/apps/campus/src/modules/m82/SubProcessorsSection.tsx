import type { Trust } from "@nexus/contracts";
import { formatDate, useText, type MessageKey } from "@nexus/i18n";
import { useSubProcessors } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, countryName, todayUtc, type TrustFormat } from "./shared";

const CATEGORY_KEY = {
  account: "m82.category.account",
  usage: "m82.category.usage",
  learner_record: "m82.category.learnerRecord",
  contact: "m82.category.contact",
  billing: "m82.category.billing",
  logs: "m82.category.logs",
} as const satisfies Readonly<Record<Trust.SubProcessor["dataCategories"][number], MessageKey>>;

/** Outside companies that process data for the platform (D216 rule 6). */
export function SubProcessorsSection({ format }: { readonly format: TrustFormat }) {
  const t = useText();
  const { locale } = format;
  const query = useSubProcessors();
  const rows = query.data?.items;
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m82.tab.subProcessors")}</h2>
      <p className="text-text-secondary">{t("m82.subProcessor.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m82.subProcessor.empty")} />
      ) : (
        <ul aria-label={t("m82.tab.subProcessors")} className="grid gap-3 md:grid-cols-2">
          {rows.map((row) => (
            <li key={row.id} className={card}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-text-primary">{row.name}</h3>
                {row.until !== null && row.until < todayUtc() && (
                  <Badge>{t("m82.subProcessor.ended")}</Badge>
                )}
              </div>
              <p>{row.purpose}</p>
              <p className="text-body-sm text-text-secondary">
                {t("m82.subProcessor.data", {
                  kinds: row.dataCategories.map((kind) => t(CATEGORY_KEY[kind])).join(" · "),
                })}
              </p>
              <p className="text-body-sm text-text-secondary">
                {t("m82.subProcessor.countries", {
                  countries: row.countries.map((code) => countryName(code, locale)).join(" · "),
                })}
              </p>
              <p className="text-body-sm text-text-secondary">
                {row.until === null
                  ? t("m82.subProcessor.since", { from: formatDate(row.since, { locale }) })
                  : t("m82.cert.valid", {
                      from: formatDate(row.since, { locale }),
                      to: formatDate(row.until, { locale }),
                    })}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
