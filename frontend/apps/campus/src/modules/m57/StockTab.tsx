import type { InventoryStore, StockItem } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useStockItems,
  useStockLevels,
  useStockMovements,
  useStockReorderSuggestions,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useId } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { MovementForm } from "./MovementForm";
import { ReorderDecision } from "./ReorderDecision";

const MOVEMENT_KIND_TONE = {
  receipt: "success",
  issue: "info",
  transfer_out: "neutral",
  transfer_in: "info",
  adjustment: "warning",
  count_correction: "warning",
} as const;

const DECISION_TONE = {
  pending: "info",
  accepted: "success",
  edited: "info",
  rejected: "neutral",
} as const;

function ReorderSuggestionsSection({
  storeId,
  itemsById,
  storesById,
}: {
  readonly storeId: string | null;
  readonly itemsById: ReadonlyMap<string, StockItem>;
  readonly storesById: ReadonlyMap<string, InventoryStore>;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const headingId = useId();
  const suggestions = useStockReorderSuggestions(storeId);

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m57.reorder.title")}
      </h2>
      {!suggestions.data || readFailed(suggestions) ? (
        <TimeQueryState query={suggestions} />
      ) : suggestions.data.items.length === 0 ? (
        <EmptyState title={t("m57.reorder.empty")} />
      ) : (
        <ul aria-label={t("m57.reorder.title")} className="space-y-3">
          {suggestions.data.items.map((suggestion) => {
            const item = itemsById.get(suggestion.stockItemId);
            const store = storesById.get(suggestion.storeId);
            const unitLabel = item ? t(`m57.unit.${camel(item.unit)}`) : null;
            const suggestedQty = formatNumber(suggestion.suggestedQuantity, safeLocale);
            const decidedQuantity =
              suggestion.decidedQuantity ??
              (suggestion.decision === "accepted" ? suggestion.suggestedQuantity : null);
            return (
              <li
                key={suggestion.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <p className="text-body-sm font-semibold text-text-primary">{t("m57.ai.label")}</p>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 tabIndex={-1} className="break-words font-semibold text-text-primary">
                    {item?.name ?? t("m57.stock.unknownItem")}
                  </h3>
                  <Badge tone={DECISION_TONE[suggestion.decision]}>
                    {t(`m57.reorder.decision.${camel(suggestion.decision)}`)}
                  </Badge>
                </div>
                <div className="space-y-1 text-body-sm text-text-secondary">
                  <p className="break-words">
                    {t("m57.stock.store", {
                      name: store?.name ?? t("m57.stock.unknownStore"),
                    })}
                  </p>
                  <p className="tabular-nums">
                    {unitLabel
                      ? t("m57.reorder.suggestedQuantity", {
                          quantity: suggestedQty,
                          unit: unitLabel,
                        })
                      : t("m57.reorder.suggestedQuantityPlain", { quantity: suggestedQty })}
                  </p>
                  {decidedQuantity !== null && (
                    <p className="tabular-nums">
                      {unitLabel
                        ? t("m57.reorder.decidedQuantity", {
                            quantity: formatNumber(decidedQuantity, safeLocale),
                            unit: unitLabel,
                          })
                        : t("m57.reorder.decidedQuantityPlain", {
                            quantity: formatNumber(decidedQuantity, safeLocale),
                          })}
                    </p>
                  )}
                </div>
                <p className="text-body-sm font-semibold text-text-primary">
                  {t("m57.ai.reasons")}
                </p>
                <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
                  {suggestion.reasons.map((reason, index) => (
                    <li key={index} className="break-words">
                      {reason}
                    </li>
                  ))}
                </ul>
                {suggestion.decision === "pending" && <ReorderDecision suggestion={suggestion} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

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
  const levels = useStockLevels(storeId);
  const movements = useStockMovements(storeId);

  const itemRows = readFailed(items) ? [] : (items.data?.items ?? []);
  const itemsById = new Map(itemRows.map((item) => [item.id, item]));
  const sortedMovements = [...(movements.data?.items ?? [])].sort((a, b) =>
    b.occurredAt.localeCompare(a.occurredAt),
  );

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
        ) : sortedMovements.length === 0 ? (
          <EmptyState title={t("m57.stock.movementsEmpty")} />
        ) : (
          <ul aria-label={t("m57.stock.movementsTitle")} className="space-y-3">
            {sortedMovements.map((movement) => {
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
