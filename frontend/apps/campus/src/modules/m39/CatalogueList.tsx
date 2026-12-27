import { CatalogueKindSchema, type CatalogueKind } from "@nexus/contracts";
import { Pager, onPage, usePageState } from "../../app/Pager";
import { useText } from "@nexus/i18n";
import { useCatalogueRecords } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { LoadState, readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";

/** Searchable catalogue: title, author or subject, filtered by kind. */
export function CatalogueList({ onOpen }: { onOpen: (recordId: string) => void }) {
  const t = useText();
  const records = useCatalogueRecords();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<CatalogueKind | null>(null);
  const paging = usePageState(`${kind} ${search}`);

  if (!records.data || readFailed(records))
    return <LoadState {...(records.isError && { retry: records.refetch })} />;
  const needle = search.trim().toLocaleLowerCase();
  const rows = records.data.items.filter(
    (row) =>
      (kind === null || row.kind === kind) &&
      (needle === "" ||
        [row.title, ...row.authors, ...row.subjects].some((text) =>
          text.toLocaleLowerCase().includes(needle),
        )),
  );

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="search"
          label={t("m39.catalogue.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label={t("m39.catalogue.kind")}
          value={kind ?? ""}
          options={[
            { value: "", label: t("m39.catalogue.allKinds") },
            ...CatalogueKindSchema.options.map((value) => ({
              value,
              label: t(`m39.kind.${camel(value)}`),
            })),
          ]}
          onChange={(e) => {
            const parsed = CatalogueKindSchema.safeParse(e.target.value);
            setKind(parsed.success ? parsed.data : null);
          }}
        />
      </div>
      {records.data.items.length === 0 ? (
        <EmptyState title={t("m39.catalogue.empty")} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m39.catalogue.noMatch")} />
      ) : (
        <ul aria-label={t("m39.catalogue.label")} className="space-y-3">
          {onPage(rows, paging).map((row) => (
            <li
              key={row.id}
              className="flex flex-col gap-3 rounded-lg border border-border-default bg-bg-surface p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <h2 id={`m39-record-${row.id}`} className="break-words font-semibold">
                  {row.title}
                </h2>
                {row.authors.length > 0 && (
                  <p className="break-words text-body-sm text-text-secondary">
                    {row.authors.join(" · ")}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral">{t(`m39.kind.${camel(row.kind)}`)}</Badge>
                  {row.digitalAccess && <Badge tone="info">{t("m39.catalogue.digital")}</Badge>}
                  {row.year !== null && (
                    <span className="text-body-sm text-text-secondary">{row.year}</span>
                  )}
                </div>
                {row.source !== "manual" && (
                  <p className="text-body-sm text-text-secondary">
                    {t(`m39.source.${camel(row.source)}`)}
                  </p>
                )}
              </div>
              <Button
                variant="secondary"
                className="min-h-11 shrink-0"
                aria-describedby={`m39-record-${row.id}`}
                onClick={() => onOpen(row.id)}
              >
                {t("m39.catalogue.open")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Pager state={paging} data={{ total: rows.length }} loading={false} />
    </div>
  );
}
