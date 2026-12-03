import type { LibraryCopyStatus } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCatalogueRecord, useLibraryCopies } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { HoldButton } from "./HoldButton";

const COPY_TONE: Record<LibraryCopyStatus, "success" | "warning" | "danger" | "neutral"> = {
  available: "success",
  on_loan: "neutral",
  on_hold: "warning",
  in_repair: "warning",
  lost: "danger",
  withdrawn: "neutral",
};

/** One catalogue record with its details and every copy on the shelves. */
export function CatalogueRecordView({ recordId }: { recordId: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const record = useCatalogueRecord(recordId);
  const copies = useLibraryCopies(recordId);

  if (!record.data || readFailed(record))
    return <LoadState {...(record.isError && { retry: record.refetch })} />;
  const row = record.data;
  const details: [string, string][] = [
    [t("m39.record.kind"), t(`m39.kind.${camel(row.kind)}`)],
    ...(row.authors.length ? [[t("m39.record.authors"), row.authors.join(" · ")]] : []),
    ...(row.isbn ? [[t("m39.record.isbn"), row.isbn]] : []),
    ...(row.publisher ? [[t("m39.record.publisher"), row.publisher]] : []),
    ...(row.year !== null ? [[t("m39.record.year"), String(row.year)]] : []),
    ...(row.subjects.length ? [[t("m39.record.subjects"), row.subjects.join(" · ")]] : []),
    ...(row.classification ? [[t("m39.record.classification"), row.classification]] : []),
  ] as [string, string][];
  const available = copies.data?.items.filter((copy) => copy.status === "available").length ?? 0;

  return (
    <article className="min-w-0 space-y-4">
      <h2 className="break-words text-section-title font-semibold text-text-primary">
        {row.title}
      </h2>
      {row.summary && <p className="break-words text-body text-text-primary">{row.summary}</p>}
      <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        {details.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="font-semibold text-text-secondary">{term}</dt>
            <dd className="break-words text-text-primary">{value}</dd>
          </div>
        ))}
      </dl>
      {row.source !== "manual" && (
        <p className="text-body-sm text-text-secondary">{t(`m39.source.${camel(row.source)}`)}</p>
      )}
      <section className="space-y-2">
        <h3 className="font-semibold text-text-primary">{t("m39.copies.title")}</h3>
        {row.digitalAccess && <p>{t("m39.copies.digital")}</p>}
        {!copies.data || readFailed(copies) ? (
          <LoadState {...(copies.isError && { retry: copies.refetch })} />
        ) : copies.data.items.length === 0 ? (
          !row.digitalAccess && <EmptyState title={t("m39.copies.empty")} />
        ) : (
          <>
            <p>
              {t("m39.copies.available", {
                available: formatNumber(available, safe),
                total: formatNumber(copies.data.items.length, safe),
              })}
            </p>
            <ul aria-label={t("m39.copies.title")} className="space-y-2">
              {copies.data.items.map((copy) => (
                <li
                  key={copy.id}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-border-default p-3"
                >
                  <span className="font-mono">{copy.barcode}</span>
                  {copy.shelf && <span className="text-text-secondary">{copy.shelf}</span>}
                  <Badge tone={COPY_TONE[copy.status]}>
                    {t(`m39.copyStatus.${camel(copy.status)}`)}
                  </Badge>
                </li>
              ))}
            </ul>
          </>
        )}
        {copies.data && !row.digitalAccess && available === 0 && <HoldButton recordId={row.id} />}
      </section>
    </article>
  );
}
