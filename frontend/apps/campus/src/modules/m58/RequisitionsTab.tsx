import type { Vendor } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import {
  useProcurementQuoteComparisons,
  usePurchaseRequisition,
  usePurchaseRequisitions,
  useVendorQuotes,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

const REQUISITION_STATUS_TONE = {
  draft: "neutral",
  submitted: "info",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

const DECISION_TONE = {
  pending: "info",
  accepted: "success",
  overridden: "warning",
  rejected: "danger",
} as const;

type VendorMap = ReadonlyMap<string, Vendor>;

function useDateTime() {
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return { safeLocale, dt: (iso: string) => formatDateTime(iso, { locale: safeLocale, timeZone }) };
}

function RequisitionManagerPanels(props: {
  readonly requisitionId: string;
  readonly vendorsById: VendorMap;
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
                  <p className="font-semibold text-text-primary">{t("m58.ai.label")}</p>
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
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function RequisitionDetailPanel(props: {
  readonly detailId: string;
  readonly requisitionId: string;
  readonly canManage: boolean;
  readonly vendorsById: VendorMap;
}) {
  const t = useText();
  const { safeLocale } = useDateTime();
  const detail = usePurchaseRequisition(props.requisitionId);
  const req = detail.data;

  return (
    <div id={props.detailId} className="space-y-3 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">
        {t("m58.requisitions.linesTitle")}
      </h4>
      {!req || readFailed(detail) ? (
        <TimeQueryState query={detail} />
      ) : (
        <div className="space-y-2">
          {req.decisionNote && (
            <p className="break-words text-body-sm text-text-secondary">
              {t("m58.requisitions.decisionNote", { note: req.decisionNote })}
            </p>
          )}
          <ul aria-label={t("m58.requisitions.linesTitle")} className="space-y-2">
            {req.lines.map((line) => {
              const qty = formatNumber(line.quantity, safeLocale);
              const unit = formatMoney(line.estimatedUnitCost, req.currency, safeLocale);
              const total = formatMoney(
                line.quantity * line.estimatedUnitCost,
                req.currency,
                safeLocale,
              );
              return (
                <li
                  key={line.lineNo}
                  className="space-y-1 rounded-md border border-border-default p-3 text-body-sm"
                >
                  <p className="break-words font-semibold text-text-primary">{line.description}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-text-secondary">
                    <span>{t("m58.requisitions.quantity", { quantity: qty })}</span>
                    <span>{t("m58.requisitions.estimatedUnitCost", { amount: unit })}</span>
                    <span className="font-medium text-text-primary">
                      {t("m58.requisitions.estimatedTotal", { amount: total })}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {props.canManage && (
        <RequisitionManagerPanels
          requisitionId={props.requisitionId}
          vendorsById={props.vendorsById}
        />
      )}
    </div>
  );
}

export interface RequisitionsTabProps {
  readonly canManage: boolean;
  readonly vendorsById: VendorMap;
}

export function RequisitionsTab({ canManage, vendorsById }: RequisitionsTabProps) {
  const t = useText();
  const { dt } = useDateTime();
  const headingId = useId();
  const detailId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const requisitions = usePurchaseRequisitions();

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m58.requisitions.title")}
      </h2>
      {!requisitions.data || readFailed(requisitions) ? (
        <TimeQueryState query={requisitions} />
      ) : requisitions.data.items.length === 0 ? (
        <EmptyState title={t("m58.requisitions.empty")} />
      ) : (
        <ul aria-label={t("m58.requisitions.title")} className="space-y-3">
          {requisitions.data.items.map((req) => {
            const expanded = selectedId === req.id;
            return (
              <li
                key={req.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="break-words font-semibold text-text-primary">{req.number}</h3>
                  <Badge tone={REQUISITION_STATUS_TONE[req.status]}>
                    {t(`m58.requisitionStatus.${camel(req.status)}`)}
                  </Badge>
                </div>
                <p className="break-words text-body-sm text-text-secondary">{req.purpose}</p>
                <p className="text-body-sm text-text-secondary">
                  {req.submittedAt
                    ? t("m58.requisitions.submittedAt", { date: dt(req.submittedAt) })
                    : t("m58.requisitions.notSubmitted")}
                </p>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelectedId(expanded ? null : req.id)}
                >
                  {t(expanded ? "m58.details.hide" : "m58.details.view")}
                </Button>
                {expanded && (
                  <RequisitionDetailPanel
                    detailId={detailId}
                    requisitionId={req.id}
                    canManage={canManage}
                    vendorsById={vendorsById}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
