import type { PurchaseRequisition, Vendor } from "@nexus/contracts";
import { formatMoney, useText } from "@nexus/i18n";
import { useProcurementQuoteComparisons, useVendorQuotes } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ComparisonDecision } from "./ComparisonDecision";
import { QuoteForm } from "./QuoteForm";
import { RaiseOrderAction } from "./RaiseOrderAction";
import { useDateTime } from "./actionError";

const DECISION_TONE = {
  pending: "info",
  accepted: "success",
  overridden: "warning",
  rejected: "danger",
} as const;

type VendorMap = ReadonlyMap<string, Vendor>;

export function RequisitionManagerPanels(props: {
  readonly requisitionId: string;
  readonly canDecideComparison: boolean;
  readonly writableRequisition: PurchaseRequisition | undefined;
  readonly vendorsById: VendorMap;
  readonly today: string;
  readonly onOrderRaised: (id: string) => void;
}) {
  const t = useText();
  const { safeLocale, dt } = useDateTime();
  const calendarDate = useCalendarDate();
  const quotes = useVendorQuotes(props.requisitionId);
  const comparisons = useProcurementQuoteComparisons(props.requisitionId);

  const quoteRows = readFailed(quotes) ? [] : (quotes.data?.items ?? []);
  const quotesById = new Map(quoteRows.map((quote) => [quote.id, quote]));
  const vendorName = (id: string) => props.vendorsById.get(id)?.name ?? t("m58.vendors.unknown");
  const quoteLabel = (quoteId: string) => {
    const quote = quotesById.get(quoteId);
    return quote
      ? t("m58.quotes.label", { ref: quote.quoteRef, vendor: vendorName(quote.vendorId) })
      : t("m58.quotes.unknown");
  };

  return (
    <div className="space-y-4 border-t border-border-default pt-3">
      <div className="space-y-2">
        <h4 className="text-body-sm font-semibold text-text-primary">{t("m58.quotes.title")}</h4>
        {props.writableRequisition?.status === "approved" && (
          <QuoteForm requisition={props.writableRequisition} vendorsById={props.vendorsById} />
        )}
        {!quotes.data || readFailed(quotes) ? (
          <TimeQueryState query={quotes} />
        ) : quoteRows.length === 0 ? (
          <EmptyState title={t("m58.quotes.empty")} />
        ) : (
          <ul aria-label={t("m58.quotes.title")} className="space-y-2">
            {quoteRows.map((quote) => {
              const total = formatMoney(quote.totalAmount, quote.currency, safeLocale);
              return (
                <li
                  key={quote.id}
                  className="space-y-0.5 rounded-md border border-border-default p-3 text-body-sm text-text-secondary"
                >
                  <p className="break-words font-semibold text-text-primary">{quote.quoteRef}</p>
                  <p className="break-words">
                    {t("m58.quotes.vendor", { name: vendorName(quote.vendorId) })}
                  </p>
                  <p className="font-medium tabular-nums text-text-primary">
                    {t("m58.quotes.total", { amount: total })}
                  </p>
                  <p>{t("m58.quotes.validUntil", { date: calendarDate(quote.validUntil) })}</p>
                  <p>{t("m58.quotes.receivedAt", { date: dt(quote.receivedAt) })}</p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t border-border-default pt-3">
        <h4 className="text-body-sm font-semibold text-text-primary">
          {t("m58.comparison.title")}
        </h4>
        {!comparisons.data || readFailed(comparisons) ? (
          <TimeQueryState query={comparisons} />
        ) : comparisons.data.items.length === 0 ? (
          <EmptyState title={t("m58.comparison.empty")} />
        ) : (
          <ul aria-label={t("m58.comparison.title")} className="space-y-2">
            {comparisons.data.items.map((c) => (
              <li
                key={c.id}
                className="space-y-2 rounded-md border border-border-default p-3 text-body-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p tabIndex={-1} className="font-semibold text-text-primary">
                    {t("m58.ai.label")}
                  </p>
                  <Badge tone={DECISION_TONE[c.decision]}>
                    {t(`m58.comparisonDecision.${camel(c.decision)}`)}
                  </Badge>
                </div>
                <p className="break-words text-text-secondary">
                  {t("m58.comparison.recommended", { quote: quoteLabel(c.recommendedQuoteId) })}
                </p>
                {c.chosenQuoteId !== null && (
                  <p className="break-words text-text-secondary">
                    {t("m58.comparison.chosen", { quote: quoteLabel(c.chosenQuoteId) })}
                  </p>
                )}
                <p className="font-semibold text-text-primary">{t("m58.comparison.rankedTitle")}</p>
                <ol
                  aria-label={t("m58.comparison.rankedTitle")}
                  className="list-decimal space-y-1 ps-5 text-text-secondary"
                >
                  {c.rankedQuoteIds.map((id) => (
                    <li key={id} className="break-words">
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span>{quoteLabel(id)}</span>
                        {id === c.recommendedQuoteId && (
                          <Badge tone="info">{t("m58.comparison.recommendedBadge")}</Badge>
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
                <p className="font-semibold text-text-primary">{t("m58.ai.reasons")}</p>
                <ul className="list-disc space-y-1 ps-5 text-text-secondary">
                  {c.reasons.map((reason, index) => (
                    <li key={index} className="break-words">
                      {reason}
                    </li>
                  ))}
                </ul>
                {props.canDecideComparison && (
                  <ComparisonDecision
                    comparison={c}
                    canAccept={quotesById.has(c.recommendedQuoteId)}
                    alternatives={c.rankedQuoteIds
                      .filter((id) => id !== c.recommendedQuoteId && quotesById.has(id))
                      .map((id) => ({ value: id, label: quoteLabel(id) }))}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      {props.writableRequisition?.status === "approved" &&
        quotes.data &&
        !readFailed(quotes) &&
        comparisons.data &&
        !readFailed(comparisons) &&
        comparisons.data.total === comparisons.data.items.length && (
          <RaiseOrderAction
            requisitionId={props.requisitionId}
            quotes={quoteRows}
            vendorsById={props.vendorsById}
            today={props.today}
            comparisons={comparisons.data.items}
            quoteLabel={quoteLabel}
            onRaised={({ id }) => props.onOrderRaised(id)}
          />
        )}
    </div>
  );
}
