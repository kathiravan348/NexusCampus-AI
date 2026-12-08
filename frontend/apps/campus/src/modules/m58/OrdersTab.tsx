import type { Vendor } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
} from "@nexus/i18n";
import { useGoodsReceipts, usePurchaseOrder, usePurchaseOrders } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

const ORDER_STATUS_TONE = {
  draft: "neutral",
  issued: "info",
  partially_received: "warning",
  received: "success",
  closed: "success",
  cancelled: "danger",
} as const;

function OrderDetailPanel({
  detailId,
  purchaseOrderId,
}: {
  readonly detailId: string;
  readonly purchaseOrderId: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const detail = usePurchaseOrder(purchaseOrderId);
  const receipts = useGoodsReceipts(purchaseOrderId);

  const lineDescriptions = new Map(
    (readFailed(detail) ? [] : (detail.data?.lines ?? [])).map((line) => [
      line.lineNo,
      line.description,
    ]),
  );

  return (
    <div id={detailId} className="space-y-4 border-t border-border-default pt-3">
      <div className="space-y-2">
        <h4 className="text-body-sm font-semibold text-text-primary">
          {t("m58.orders.linesTitle")}
        </h4>
        {!detail.data || readFailed(detail) ? (
          <TimeQueryState query={detail} />
        ) : (
          <ul aria-label={t("m58.orders.linesTitle")} className="space-y-2">
            {detail.data.lines.map((line) => (
              <li
                key={line.lineNo}
                className="space-y-1 rounded-md border border-border-default p-3 text-body-sm"
              >
                <p className="break-words font-semibold text-text-primary">{line.description}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-text-secondary">
                  <span>
                    {t("m58.orders.quantity", {
                      quantity: formatNumber(line.quantity, safeLocale),
                    })}
                  </span>
                  <span>
                    {t("m58.orders.unitPrice", {
                      amount: formatMoney(line.unitPrice, detail.data.currency, safeLocale),
                    })}
                  </span>
                  <span className="font-medium text-text-primary">
                    {t("m58.orders.lineTotal", {
                      amount: formatMoney(
                        line.quantity * line.unitPrice,
                        detail.data.currency,
                        safeLocale,
                      ),
                    })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t border-border-default pt-3">
        <h4 className="text-body-sm font-semibold text-text-primary">{t("m58.receipts.title")}</h4>
        {!receipts.data || readFailed(receipts) ? (
          <TimeQueryState query={receipts} />
        ) : receipts.data.items.length === 0 ? (
          <EmptyState title={t("m58.receipts.empty")} />
        ) : (
          <ul aria-label={t("m58.receipts.title")} className="space-y-2">
            {receipts.data.items.map((receipt) => (
              <li
                key={receipt.id}
                className="space-y-2 rounded-md border border-border-default p-3 text-body-sm"
              >
                <p className="font-medium text-text-primary">
                  {t("m58.receipts.receivedAt", {
                    date: formatDateTime(receipt.receivedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
                <ul className="space-y-1.5">
                  {receipt.lines.map((line) => {
                    const description = lineDescriptions.get(line.lineNo);
                    return (
                      <li key={line.lineNo} className="space-y-0.5 text-text-secondary">
                        <p className="break-words font-medium text-text-primary">
                          {description ??
                            t("m58.receipts.lineLabel", {
                              lineNo: formatNumber(line.lineNo, safeLocale),
                            })}
                        </p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                          <span>
                            {t("m58.receipts.receivedQuantity", {
                              quantity: formatNumber(line.receivedQuantity, safeLocale),
                            })}
                          </span>
                          <span>
                            {t("m58.receipts.acceptedQuantity", {
                              quantity: formatNumber(line.acceptedQuantity, safeLocale),
                            })}
                          </span>
                        </div>
                        {line.rejectionNote && (
                          <p className="break-words">
                            {t("m58.receipts.rejectionNote", { note: line.rejectionNote })}
                          </p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export interface OrdersTabProps {
  readonly vendorsById: ReadonlyMap<string, Vendor>;
}

export function OrdersTab({ vendorsById }: OrdersTabProps) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const headingId = useId();
  const detailId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const orders = usePurchaseOrders();

  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m58.orders.title")}
      </h2>
      {!orders.data || readFailed(orders) ? (
        <TimeQueryState query={orders} />
      ) : orders.data.items.length === 0 ? (
        <EmptyState title={t("m58.orders.empty")} />
      ) : (
        <ul aria-label={t("m58.orders.title")} className="space-y-3">
          {orders.data.items.map((order) => {
            const expanded = selectedId === order.id;
            return (
              <li
                key={order.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="break-words font-semibold text-text-primary">{order.number}</h3>
                  <Badge tone={ORDER_STATUS_TONE[order.status]}>
                    {t(`m58.orderStatus.${camel(order.status)}`)}
                  </Badge>
                </div>
                <div className="space-y-1 text-body-sm text-text-secondary">
                  <p className="break-words">
                    {t("m58.orders.vendor", {
                      name: vendorsById.get(order.vendorId)?.name ?? t("m58.vendors.unknown"),
                    })}
                  </p>
                  <p className="font-medium tabular-nums text-text-primary">
                    {t("m58.orders.total", {
                      amount: formatMoney(order.totalAmount, order.currency, safeLocale),
                    })}
                  </p>
                  {order.issuedAt && (
                    <p>
                      {t("m58.orders.issuedAt", {
                        date: formatDateTime(order.issuedAt, { locale: safeLocale, timeZone }),
                      })}
                    </p>
                  )}
                  {order.cancelReason && (
                    <p className="break-words">
                      {t("m58.orders.cancelReason", { reason: order.cancelReason })}
                    </p>
                  )}
                </div>
                <Button
                  variant="secondary"
                  className="min-h-11"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelectedId(expanded ? null : order.id)}
                >
                  {t(expanded ? "m58.details.hide" : "m58.details.view")}
                </Button>
                {expanded && <OrderDetailPanel detailId={detailId} purchaseOrderId={order.id} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
