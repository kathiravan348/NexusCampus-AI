import { formatMoney, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAsset, useAssetDepreciations, useAssets } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { AssetFilters, type AssetFilter } from "./AssetFilters";
import { AssetStatusAction } from "./AssetStatusAction";

const ASSET_STATUS_TONE = {
  in_use: "success",
  in_store: "info",
  under_repair: "warning",
  disposed: "neutral",
  lost: "danger",
} as const;

type ResolveStaffName = (staffProfileId: string, index?: number) => string;

function AssetDepreciationPanel({ assetId }: { readonly assetId: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const depreciations = useAssetDepreciations(assetId);

  return (
    <div className="space-y-2 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">
        {t("m57.depreciation.title")}
      </h4>
      {!depreciations.data || readFailed(depreciations) ? (
        <TimeQueryState query={depreciations} />
      ) : depreciations.data.items.length === 0 ? (
        <EmptyState title={t("m57.depreciation.empty")} />
      ) : (
        <ul aria-label={t("m57.depreciation.title")} className="space-y-2">
          {depreciations.data.items.map((row) => {
            const money = (minor: number) => formatMoney(minor, row.currency, safeLocale);
            return (
              <li
                key={`${row.assetId}-${row.asOf}`}
                className="space-y-2 rounded-md border border-border-default p-3"
              >
                <p className="text-body-sm font-medium text-text-primary">
                  {t("m57.depreciation.asOf", { date: calendarDate(row.asOf) })}
                </p>
                <dl className="grid grid-cols-2 gap-3 text-body-sm sm:grid-cols-4">
                  <div>
                    <dt className="text-text-secondary">{t("m57.depreciation.purchaseCost")}</dt>
                    <dd className="font-medium tabular-nums text-text-primary">
                      {money(row.purchaseCost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">{t("m57.depreciation.residualValue")}</dt>
                    <dd className="font-medium tabular-nums text-text-primary">
                      {money(row.residualValue)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">{t("m57.depreciation.accumulated")}</dt>
                    <dd className="font-medium tabular-nums text-text-primary">
                      {money(row.accumulated)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary">{t("m57.depreciation.bookValue")}</dt>
                    <dd className="font-semibold tabular-nums text-text-primary">
                      {money(row.bookValue)}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function AssetDetailPanel({
  detailId,
  assetId,
  canManage,
}: {
  readonly detailId: string;
  readonly assetId: string;
  readonly canManage: boolean;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const detail = useAsset(assetId);

  return (
    <div id={detailId} className="space-y-3 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">
        {t("m57.assets.detailsTitle")}
      </h4>
      {!detail.data || readFailed(detail) ? (
        <TimeQueryState query={detail} />
      ) : (
        <dl className="grid grid-cols-1 gap-3 text-body-sm sm:grid-cols-2">
          <div>
            <dt className="text-text-secondary">{t("m57.assets.depreciationMethod")}</dt>
            <dd className="font-medium text-text-primary">
              {t(`m57.depreciationMethod.${camel(detail.data.depreciationMethod)}`)}
            </dd>
          </div>
          {detail.data.usefulLifeMonths !== null && (
            <div>
              <dt className="text-text-secondary">{t("m57.assets.usefulLife")}</dt>
              <dd className="font-medium tabular-nums text-text-primary">
                {t("m57.assets.usefulLifeMonths", {
                  months: formatNumber(detail.data.usefulLifeMonths, safeLocale),
                })}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-text-secondary">{t("m57.assets.residualValue")}</dt>
            <dd className="font-medium tabular-nums text-text-primary">
              {formatMoney(detail.data.residualValue, detail.data.currency, safeLocale)}
            </dd>
          </div>
          {detail.data.disposedOn !== null && (
            <div>
              <dt className="text-text-secondary">{t("m57.assets.disposedOn")}</dt>
              <dd className="font-medium text-text-primary">
                {calendarDate(detail.data.disposedOn)}
              </dd>
            </div>
          )}
        </dl>
      )}
      {canManage && detail.data && !readFailed(detail) && <AssetStatusAction asset={detail.data} />}
      {canManage && <AssetDepreciationPanel assetId={assetId} />}
    </div>
  );
}

function AssetsRegister({
  canManage,
  staffName,
}: {
  readonly canManage: boolean;
  readonly staffName: ResolveStaffName;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const headingId = useId();
  const detailId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<AssetFilter>({});
  const paging = usePageState(`${filter.category ?? ""}/${filter.status ?? ""}`);
  const assets = useAssets({ ...pageOf(paging), ...filter });

  if (!assets.data || readFailed(assets)) return <TimeQueryState query={assets} />;

  const items = assets.data.items;
  const custodianIds = [
    ...new Set(
      items.map((asset) => asset.custodianStaffProfileId).filter((id): id is string => id !== null),
    ),
  ].sort((a, b) => a.localeCompare(b));

  const custodianLabel = (id: string | null) => {
    if (id === null) return t("m57.assets.noCustodian");
    const index = custodianIds.indexOf(id);
    return staffName(id, index >= 0 ? index : undefined);
  };

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m57.assets.title")}
      </h2>
      <AssetFilters filter={filter} onChange={setFilter} />
      {items.length === 0 ? (
        <EmptyState title={t("m57.assets.empty")} />
      ) : (
        <ul aria-label={t("m57.assets.title")} className="space-y-3">
          {items.map((asset) => {
            const expanded = selectedId === asset.id;
            return (
              <li
                key={asset.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <h3 className="break-words font-semibold text-text-primary">{asset.name}</h3>
                    <p className="text-body-sm text-text-secondary">
                      {t("m57.assets.tag", { tag: asset.tag })}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="neutral">{t(`m57.assetCategory.${camel(asset.category)}`)}</Badge>
                    <Badge tone={ASSET_STATUS_TONE[asset.status]}>
                      {t(`m57.assetStatus.${camel(asset.status)}`)}
                    </Badge>
                  </div>
                </div>
                <div className="space-y-1 text-body-sm text-text-secondary">
                  <p className="break-words">
                    {t("m57.assets.location", {
                      location: asset.locationText ?? t("m57.assets.noLocation"),
                    })}
                  </p>
                  <p className="break-words">
                    {t("m57.assets.custodian", {
                      name: custodianLabel(asset.custodianStaffProfileId),
                    })}
                  </p>
                  <p>{t("m57.assets.purchasedOn", { date: calendarDate(asset.purchasedOn) })}</p>
                  <p className="font-medium tabular-nums text-text-primary">
                    {t("m57.assets.cost", {
                      amount: formatMoney(asset.purchaseCost, asset.currency, safeLocale),
                    })}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelectedId(expanded ? null : asset.id)}
                >
                  {t(expanded ? "m57.details.hide" : "m57.details.view")}
                </Button>
                {expanded && (
                  <AssetDetailPanel detailId={detailId} assetId={asset.id} canManage={canManage} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={assets.data} loading={assets.isFetching} />
    </section>
  );
}

function AssetsWithStaffNames({ canManage }: { readonly canManage: boolean }) {
  const staffName = useM49StaffName();
  return <AssetsRegister canManage={canManage} staffName={staffName} />;
}

function AssetsWithFallbackNames({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const staffName: ResolveStaffName = (_id, index) =>
    index !== undefined ? t("m49.staff.numbered", { number: index + 1 }) : t("m49.staff.unknown");
  return <AssetsRegister canManage={canManage} staffName={staffName} />;
}

export interface AssetsTabProps {
  readonly canManage: boolean;
  readonly canReadStaff: boolean;
}

export function AssetsTab({ canManage, canReadStaff }: AssetsTabProps) {
  return canReadStaff ? (
    <AssetsWithStaffNames canManage={canManage} />
  ) : (
    <AssetsWithFallbackNames canManage={canManage} />
  );
}
