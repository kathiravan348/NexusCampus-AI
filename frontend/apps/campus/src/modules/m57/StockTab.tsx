import type { InventoryStore } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useStockItems, useStockLevels, useStockMovements } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useId } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { MovementForm } from "./MovementForm";
import { ReorderSuggestionsSection } from "./ReorderSuggestions";

const MOVEMENT_KIND_TONE = {
  receipt: "success",
  issue: "info",
  transfer_out: "neutral",
  transfer_in: "info",
  adjustment: "warning",
  count_correction: "warning",
} as const;

export interface StockTabProps {
  readonly storeId: string | null;
  readonly canManage: boolean;
  readonly canReadStaff: boolean;
  readonly storesById: ReadonlyMap<string, InventoryStore>;
}

export function StockTab({ storeId, canManage, canReadStaff, storesById }: StockTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const levelsHeadingId = useId();
  const movementsHeadingId = useId();
  const items = useStockItems();
  const levelPages = usePageState(storeId ?? "");
  const movementPages = usePageState(storeId ?? "");
  const levels = useStockLevels(storeId, pageOf(levelPages));
  const movements = useStockMovements(storeId, null, pageOf(movementPages));

  const itemRows = readFailed(items) ? [] : (items.data?.items ?? []);
  const itemsById = new Map(itemRows.map((item) => [item.id, item]));

  return (
    <div className="min-w-0 space-y-6">
      <section aria-labelledby={levelsHeadingId} className="space-y-3">
        <h2 id={levelsHeadingId} className="text-section-title font-semibold text-text-primary">
          {t("m57.stock.levelsTitle")}
        </h2>
        {!levels.data || readFailed(levels) ? (
          <TimeQueryState query={levels} />
        ) : !items.data || readFailed(items) ? (
          <TimeQueryState query={items} />
        ) : levels.data.items.length === 0 ? (
          <EmptyState title={t("m57.stock.levelsEmpty")} />
        ) : (
          <ul aria-label={t("m57.stock.levelsTitle")} className="space-y-3">
            {levels.data.items.map((level) => {
              const item = itemsById.get(level.stockItemId);
              const store = storesById.get(level.storeId);
              const unitLabel = item ? t(`m57.unit.${camel(item.unit)}`) : null;
              const onHand = formatNumber(level.onHand, safeLocale);
              return (
                <li
                  key={`${level.storeId}-${level.stockItemId}`}
                  className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="break-words font-semibold text-text-primary">
                      {item?.name ?? t("m57.stock.unknownItem")}
                    </h3>
                    {level.belowReorder && (
                      <Badge tone="warning">{t("m57.stock.belowReorder")}</Badge>
                    )}
                  </div>
                  <div className="space-y-1 text-body-sm text-text-secondary">
                    <p className="break-words">
                      {t("m57.stock.store", {
                        name: store?.name ?? t("m57.stock.unknownStore"),
                      })}
                    </p>
                    {item && <p>{t("m57.stock.sku", { sku: item.sku })}</p>}
                    <p className="font-medium tabular-nums text-text-primary">
                      {unitLabel
                        ? t("m57.stock.onHand", { quantity: onHand, unit: unitLabel })
                        : t("m57.stock.onHandPlain", { quantity: onHand })}
                    </p>
                    {item && unitLabel && (
                      <p className="tabular-nums">
                        {t("m57.stock.reorderLevel", {
                          quantity: formatNumber(item.reorderLevel, safeLocale),
                          unit: unitLabel,
                        })}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <Pager state={levelPages} data={levels.data} loading={levels.isFetching} />
      </section>

      <section aria-labelledby={movementsHeadingId} className="space-y-3">
        <h2 id={movementsHeadingId} className="text-section-title font-semibold text-text-primary">
          {t("m57.stock.movementsTitle")}
        </h2>
        {canManage && (
          <MovementForm
            storeId={storeId}
            stores={[...storesById.values()]}
            items={itemRows}
            canReadStaff={canReadStaff}
          />
        )}
        {!movements.data || readFailed(movements) ? (
          <TimeQueryState query={movements} />
        ) : movements.data.items.length === 0 ? (
          <EmptyState title={t("m57.stock.movementsEmpty")} />
        ) : (
          <ul aria-label={t("m57.stock.movementsTitle")} className="space-y-3">
            {movements.data.items.map((movement) => {
              const item = itemsById.get(movement.stockItemId);
              const store = storesById.get(movement.storeId);
              const counterpart = movement.counterpartStoreId
                ? storesById.get(movement.counterpartStoreId)
                : undefined;
              const unitLabel = item ? t(`m57.unit.${camel(item.unit)}`) : null;
              const qty = formatNumber(movement.quantity, safeLocale);
              return (
                <li
                  key={movement.id}
                  className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="break-words font-semibold text-text-primary">
                      {item?.name ?? t("m57.stock.unknownItem")}
                    </h3>
                    <Badge tone={MOVEMENT_KIND_TONE[movement.kind]}>
                      {t(`m57.movementKind.${camel(movement.kind)}`)}
                    </Badge>
                  </div>
                  <div className="space-y-1 text-body-sm text-text-secondary">
                    <p>
                      {t("m57.stock.movementDate", {
                        date: formatDateTime(movement.occurredAt, {
                          locale: safeLocale,
                          timeZone,
                        }),
                      })}
                    </p>
                    <p className="font-medium tabular-nums text-text-primary">
                      {unitLabel
                        ? t("m57.stock.movementQuantity", { quantity: qty, unit: unitLabel })
                        : t("m57.stock.movementQuantityPlain", { quantity: qty })}
                    </p>
                    <p className="break-words">
                      {t("m57.stock.store", {
                        name: store?.name ?? t("m57.stock.unknownStore"),
                      })}
                    </p>
                    {counterpart && (
                      <p className="break-words">
                        {t("m57.stock.counterpartStore", { name: counterpart.name })}
                      </p>
                    )}
                    {movement.reason && (
                      <p className="break-words">
                        {t("m57.stock.reason", { reason: movement.reason })}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <Pager state={movementPages} data={movements.data} loading={movements.isFetching} />
      </section>

      {canManage && (
        <ReorderSuggestionsSection
          storeId={storeId}
          itemsById={itemsById}
          storesById={storesById}
        />
      )}
    </div>
  );
}
