import type { PurchaseThreeWayMatch, Vendor } from "@nexus/contracts";
import { formatMoney, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { usePurchaseThreeWayMatches, useVendorInvoices } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useId } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { InvoiceDecision } from "./InvoiceDecision";
import { InvoiceForm } from "./InvoiceForm";

const INVOICE_STATUS_TONE = {
  received: "neutral",
  matched: "success",
  mismatch: "warning",
  approved: "info",
  paid: "success",
  rejected: "danger",
} as const;

const MATCH_RESULT_TONE = {
  match: "success",
  quantity_mismatch: "warning",
  price_mismatch: "danger",
} as const;

function InvoiceMatchBlock({ match }: { readonly match: PurchaseThreeWayMatch }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const money = (minor: number) => formatMoney(minor, match.currency, safeLocale);

  return (
    <div className="space-y-3 rounded-md border border-border-default p-3 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold text-text-primary">{t("m58.match.title")}</h4>
        <Badge tone={MATCH_RESULT_TONE[match.result]}>
          {t(`m58.matchResult.${camel(match.result)}`)}
        </Badge>
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-text-secondary">{t("m58.match.orderedAmount")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">
            {money(match.orderedAmount)}
          </dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m58.match.receivedAmount")}</dt>
          <dd className="font-medium tabular-nums text-text-primary">
            {money(match.receivedAmount)}
          </dd>
        </div>
        <div>
          <dt className="text-text-secondary">{t("m58.match.invoicedAmount")}</dt>
          <dd className="font-semibold tabular-nums text-text-primary">
            {money(match.invoicedAmount)}
          </dd>
        </div>
      </dl>
      <ul aria-label={t("m58.match.linesTitle")} className="space-y-2">
        {match.lines.map((line) => {
          const invoiceDiff = line.invoicedQuantity - line.acceptedQuantity;
          const receiptDiff = line.acceptedQuantity - line.orderedQuantity;
          const hasDiff = invoiceDiff !== 0 || receiptDiff !== 0;
          return (
            <li
              key={line.lineNo}
              className="space-y-1 rounded-md border border-border-default p-2.5"
            >
              <p className="font-medium text-text-primary">
                {t("m58.match.lineLabel", { lineNo: formatNumber(line.lineNo, safeLocale) })}
              </p>
              <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-text-secondary">
                <span>
                  {t("m58.match.ordered", {
                    quantity: formatNumber(line.orderedQuantity, safeLocale),
                  })}
                </span>
                <span>
                  {t("m58.match.accepted", {
                    quantity: formatNumber(line.acceptedQuantity, safeLocale),
                  })}
                </span>
                <span>
                  {t("m58.match.invoiced", {
                    quantity: formatNumber(line.invoicedQuantity, safeLocale),
                  })}
                </span>
              </div>
              {!hasDiff ? (
                <p className="text-text-secondary">{t("m58.match.linesMatched")}</p>
              ) : (
                <div className="space-y-0.5 tabular-nums text-text-primary">
                  {invoiceDiff !== 0 && (
                    <p>
                      {t("m58.match.quantityDiff", {
                        quantity: formatNumber(invoiceDiff, safeLocale),
                      })}
                    </p>
                  )}
                  {receiptDiff !== 0 && (
                    <p>
                      {t("m58.match.receiptDiff", {
                        quantity: formatNumber(receiptDiff, safeLocale),
                      })}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export interface InvoicesTabProps {
  readonly vendorsById: ReadonlyMap<string, Vendor>;
  readonly canManage: boolean;
  readonly canDecide: boolean;
}

export function InvoicesTab({ vendorsById, canManage, canDecide }: InvoicesTabProps) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const headingId = useId();
  const paging = usePageState();
  const invoices = useVendorInvoices(null, pageOf(paging));
  const matches = usePurchaseThreeWayMatches();

  const matchesByInvoiceId = new Map(
    (readFailed(matches) ? [] : (matches.data?.items ?? [])).map((match) => [
      match.vendorInvoiceId,
      match,
    ]),
  );

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m58.invoices.title")}
      </h2>
      {canManage && <InvoiceForm />}
      {!invoices.data || readFailed(invoices) ? (
        <TimeQueryState query={invoices} />
      ) : invoices.data.items.length === 0 ? (
        <EmptyState title={t("m58.invoices.empty")} />
      ) : (
        <ul aria-label={t("m58.invoices.title")} className="space-y-3">
          {invoices.data.items.map((invoice) => {
            const match = matchesByInvoiceId.get(invoice.id);
            return (
              <li
                key={invoice.id}
                className="min-w-0 space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="break-words font-semibold text-text-primary">
                    {invoice.invoiceNumber}
                  </h3>
                  <Badge tone={INVOICE_STATUS_TONE[invoice.status]}>
                    {t(`m58.invoiceStatus.${camel(invoice.status)}`)}
                  </Badge>
                </div>
                <div className="space-y-1 text-body-sm text-text-secondary">
                  <p className="break-words">
                    {t("m58.invoices.vendor", {
                      name: vendorsById.get(invoice.vendorId)?.name ?? t("m58.vendors.unknown"),
                    })}
                  </p>
                  <p className="tabular-nums">
                    {t("m58.invoiceAction.subtotal", {
                      amount: formatMoney(invoice.subtotalAmount, invoice.currency, safeLocale),
                    })}
                  </p>
                  <p className="font-medium tabular-nums text-text-primary">
                    {t("m58.invoices.total", {
                      amount: formatMoney(invoice.totalAmount, invoice.currency, safeLocale),
                    })}
                  </p>
                  <p>{t("m58.invoices.dueDate", { date: calendarDate(invoice.dueDate) })}</p>
                  {invoice.rejectionNote && (
                    <p className="break-words">
                      {t("m58.invoices.rejectionNote", { note: invoice.rejectionNote })}
                    </p>
                  )}
                </div>
                {!matches.data || readFailed(matches) ? (
                  <TimeQueryState query={matches} />
                ) : match ? (
                  <InvoiceMatchBlock match={match} />
                ) : (
                  <div className="space-y-1 border-t border-border-default pt-3 text-body-sm">
                    <h4 className="font-semibold text-text-primary">{t("m58.match.title")}</h4>
                    <p className="text-text-secondary">{t("m58.match.empty")}</p>
                  </div>
                )}
                {canDecide && (
                  <InvoiceDecision
                    invoice={invoice}
                    matched={
                      match?.result === "match" && match.purchaseOrderId === invoice.purchaseOrderId
                    }
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={invoices.data} loading={invoices.isFetching} />
    </section>
  );
}
