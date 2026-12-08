import type { Asset, InventoryStore, StockItem } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useAssetAuditLines,
  useAssetAudits,
  useAssets,
  useStockCountLines,
  useStockCounts,
  useStockItems,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

const COUNT_STATUS_TONE = {
  planned: "neutral",
  counting: "info",
  submitted: "warning",
  approved: "success",
  cancelled: "neutral",
} as const;

const AUDIT_STATUS_TONE = {
  open: "info",
  closed: "success",
} as const;

const AUDIT_RESULT_TONE = {
  found: "success",
  missing: "danger",
  damaged: "warning",
  moved: "info",
} as const;

function StockCountLinesPanel({
  detailId,
  stockCountId,
  itemsById,
}: {
  readonly detailId: string;
  readonly stockCountId: string;
  readonly itemsById: ReadonlyMap<string, StockItem>;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const lines = useStockCountLines(stockCountId);

  return (
    <div id={detailId} className="space-y-2 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m57.counts.linesTitle")}</h4>
      {!lines.data || readFailed(lines) ? (
        <TimeQueryState query={lines} />
      ) : lines.data.items.length === 0 ? (
        <EmptyState title={t("m57.counts.linesEmpty")} />
      ) : (
        <ul aria-label={t("m57.counts.linesTitle")} className="space-y-2">
          {lines.data.items.map((line) => {
            const item = itemsById.get(line.stockItemId);
            return (
              <li
                key={line.id}
                className="space-y-1 rounded-md border border-border-default p-3 text-body-sm"
              >
                <p className="break-words font-semibold text-text-primary">
                  {item?.name ?? t("m57.stock.unknownItem")}
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-text-secondary">
                  <span>
                    {t("m57.counts.expected", {
                      quantity: formatNumber(line.expectedQuantity, safeLocale),
                    })}
                  </span>
                  <span>
                    {t("m57.counts.counted", {
                      quantity: formatNumber(line.countedQuantity, safeLocale),
                    })}
                  </span>
                  <span>
                    {t("m57.counts.variance", {
                      quantity: formatNumber(line.variance, safeLocale),
                    })}
                  </span>
                </div>
                {line.note && (
                  <p className="break-words text-text-secondary">
                    {t("m57.counts.note", { note: line.note })}
                  </p>
                )}
                <p className="text-text-secondary">
                  {t("m57.counts.countedAt", {
                    date: formatDateTime(line.countedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AssetAuditLinesPanel({
  detailId,
  assetAuditId,
  assetsById,
}: {
  readonly detailId: string;
  readonly assetAuditId: string;
  readonly assetsById: ReadonlyMap<string, Asset>;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const lines = useAssetAuditLines(assetAuditId);

  return (
    <div id={detailId} className="space-y-2 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m57.audits.linesTitle")}</h4>
      {!lines.data || readFailed(lines) ? (
        <TimeQueryState query={lines} />
      ) : lines.data.items.length === 0 ? (
        <EmptyState title={t("m57.audits.linesEmpty")} />
      ) : (
        <ul aria-label={t("m57.audits.linesTitle")} className="space-y-2">
          {lines.data.items.map((line) => {
            const asset = assetsById.get(line.assetId);
            return (
              <li
                key={line.id}
                className="space-y-1 rounded-md border border-border-default p-3 text-body-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="break-words font-semibold text-text-primary">
                    {asset
                      ? t("m57.audits.assetLabel", { tag: asset.tag, name: asset.name })
                      : t("m57.assets.unknownAsset")}
                  </p>
                  <Badge tone={AUDIT_RESULT_TONE[line.result]}>
                    {t(`m57.auditResult.${camel(line.result)}`)}
                  </Badge>
                </div>
                {line.foundLocationText && (
                  <p className="break-words text-text-secondary">
                    {t("m57.audits.foundLocation", { location: line.foundLocationText })}
                  </p>
                )}
                {line.note && (
                  <p className="break-words text-text-secondary">
                    {t("m57.audits.note", { note: line.note })}
                  </p>
                )}
                <p className="text-text-secondary">
                  {t("m57.audits.checkedAt", {
                    date: formatDateTime(line.checkedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export interface CountsTabProps {
  readonly storeId: string | null;
  readonly storesById: ReadonlyMap<string, InventoryStore>;
}

export function CountsTab({ storeId, storesById }: CountsTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const countsHeadingId = useId();
  const auditsHeadingId = useId();
  const countDetailId = useId();
  const auditDetailId = useId();
  const [selectedCountId, setSelectedCountId] = useState<string | null>(null);
  const [selectedAuditId, setSelectedAuditId] = useState<string | null>(null);

  const counts = useStockCounts(storeId);
  const items = useStockItems();
  const audits = useAssetAudits();
  const assets = useAssets();

  const itemsById = new Map(
    (readFailed(items) ? [] : (items.data?.items ?? [])).map((i) => [i.id, i]),
  );
  const assetsById = new Map(
    (readFailed(assets) ? [] : (assets.data?.items ?? [])).map((a) => [a.id, a]),
  );
  const sortedCounts = [...(counts.data?.items ?? [])].sort((a, b) =>
    b.scheduledOn.localeCompare(a.scheduledOn),
  );
  const sortedAudits = [...(audits.data?.items ?? [])].sort((a, b) =>
    b.startedOn.localeCompare(a.startedOn),
  );
  const dateTime = (instant: string) => formatDateTime(instant, { locale: safeLocale, timeZone });

  return (
    <div className="min-w-0 space-y-6">
      <section aria-labelledby={countsHeadingId} className="space-y-3">
        <h2 id={countsHeadingId} className="text-section-title font-semibold text-text-primary">
          {t("m57.counts.title")}
        </h2>
        {!counts.data || readFailed(counts) ? (
          <TimeQueryState query={counts} />
        ) : sortedCounts.length === 0 ? (
          <EmptyState title={t("m57.counts.empty")} />
        ) : (
          <ul aria-label={t("m57.counts.title")} className="space-y-3">
            {sortedCounts.map((count) => {
              const expanded = selectedCountId === count.id;
              const store = storesById.get(count.storeId);
              return (
                <li
                  key={count.id}
                  className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="break-words font-semibold text-text-primary">
                      {store?.name ?? t("m57.stock.unknownStore")}
                    </h3>
                    <Badge tone={COUNT_STATUS_TONE[count.status]}>
                      {t(`m57.countStatus.${camel(count.status)}`)}
                    </Badge>
                  </div>
                  <div className="space-y-1 text-body-sm text-text-secondary">
                    <p>{t("m57.counts.scheduledOn", { date: calendarDate(count.scheduledOn) })}</p>
                    {count.startedAt && (
                      <p>{t("m57.counts.startedAt", { date: dateTime(count.startedAt) })}</p>
                    )}
                    {count.submittedAt && (
                      <p>{t("m57.counts.submittedAt", { date: dateTime(count.submittedAt) })}</p>
                    )}
                    {count.approvedAt && (
                      <p>{t("m57.counts.approvedAt", { date: dateTime(count.approvedAt) })}</p>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    aria-expanded={expanded}
                    aria-controls={expanded ? countDetailId : undefined}
                    onClick={() => setSelectedCountId(expanded ? null : count.id)}
                  >
                    {t(expanded ? "m57.details.hide" : "m57.details.view")}
                  </Button>
                  {expanded && (
                    <StockCountLinesPanel
                      detailId={countDetailId}
                      stockCountId={count.id}
                      itemsById={itemsById}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby={auditsHeadingId} className="space-y-3">
        <h2 id={auditsHeadingId} className="text-section-title font-semibold text-text-primary">
          {t("m57.audits.title")}
        </h2>
        {!audits.data || readFailed(audits) ? (
          <TimeQueryState query={audits} />
        ) : sortedAudits.length === 0 ? (
          <EmptyState title={t("m57.audits.empty")} />
        ) : (
          <ul aria-label={t("m57.audits.title")} className="space-y-3">
            {sortedAudits.map((audit) => {
              const expanded = selectedAuditId === audit.id;
              return (
                <li
                  key={audit.id}
                  className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="break-words font-semibold text-text-primary">
                      {t("m57.audits.heading", { date: calendarDate(audit.startedOn) })}
                    </h3>
                    <Badge tone={AUDIT_STATUS_TONE[audit.status]}>
                      {t(`m57.auditStatus.${camel(audit.status)}`)}
                    </Badge>
                  </div>
                  {audit.closedOn && (
                    <p className="text-body-sm text-text-secondary">
                      {t("m57.audits.closedOn", { date: calendarDate(audit.closedOn) })}
                    </p>
                  )}
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    aria-expanded={expanded}
                    aria-controls={expanded ? auditDetailId : undefined}
                    onClick={() => setSelectedAuditId(expanded ? null : audit.id)}
                  >
                    {t(expanded ? "m57.details.hide" : "m57.details.view")}
                  </Button>
                  {expanded && (
                    <AssetAuditLinesPanel
                      detailId={auditDetailId}
                      assetAuditId={audit.id}
                      assetsById={assetsById}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
