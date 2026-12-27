import type { InventoryStore, StockItem } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useStockReorderSuggestions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useId } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ReorderDecision } from "./ReorderDecision";

const DECISION_TONE = {
  pending: "info",
  accepted: "success",
  edited: "info",
  rejected: "neutral",
} as const;

/** Hints of the assistant what to order: those that wait for a decision first. */
export function ReorderSuggestionsSection({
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
  const paging = usePageState(storeId ?? "");
  const suggestions = useStockReorderSuggestions(storeId, pageOf(paging));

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
      <Pager state={paging} data={suggestions.data} loading={suggestions.isFetching} />
    </section>
  );
}
