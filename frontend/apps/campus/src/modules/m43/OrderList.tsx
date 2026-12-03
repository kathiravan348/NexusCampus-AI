import type { StoreOrder } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCoupons, useMe, useStoreOrders } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { LoadState, readFailed } from "../m35/MasteryList";
import { maskEmail, useProductTitle, useStoreFormat } from "./ProductList";
import { RefundButton } from "./RefundButton";

const STATUS_TONE = {
  pending: "info",
  paid: "success",
  fulfilled: "success",
  refunded: "neutral",
  cancelled: "neutral",
  failed: "danger",
} as const;

/** Lines and totals of one order; the provider holds card data, so none is ever shown. */
function OrderDetail({ order }: { order: StoreOrder }) {
  const t = useText();
  const title = useProductTitle();
  const coupons = useCoupons();
  const { money, time } = useStoreFormat();
  const cash = (minor: number) => money(minor, order.currency);
  const coupon = coupons.data?.items.find((row) => row.id === order.couponId);
  return (
    <div className="space-y-2 rounded-md bg-bg-raised p-3 text-body-sm">
      <ul aria-label={t("m43.orders.lines")} className="space-y-1">
        {order.lines.map((line) => (
          <li key={line.productId} className="break-words">
            {t("m43.orders.line", {
              product: title(line.productId),
              quantity: line.quantity,
              price: cash(line.unitPrice),
            })}
            {line.discount > 0 &&
              ` · ${t("m43.orders.lineDiscount", { amount: cash(line.discount) })}`}
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt>{t("m43.orders.subtotal")}</dt>
        <dd>{cash(order.subtotal)}</dd>
        <dt>{t("m43.orders.discount")}</dt>
        <dd>{cash(order.discountTotal)}</dd>
        <dt>{t("m43.orders.tax")}</dt>
        <dd>{cash(order.taxTotal)}</dd>
        <dt className="font-semibold">{t("m43.orders.total")}</dt>
        <dd className="font-semibold">{cash(order.total)}</dd>
      </dl>
      {coupon && <p>{t("m43.orders.coupon", { code: coupon.code })}</p>}
      <p className="break-all">
        {t("m43.orders.provider", {
          provider: order.provider,
          reference: order.gatewayReference ?? t("m43.orders.noReference"),
        })}
      </p>
      {order.paidAt && <p>{t("m43.orders.paidAt", { time: time(order.paidAt) })}</p>}
    </div>
  );
}

/** Orders, newest first: time, status, total and a masked buyer e-mail unless the viewer manages the store. */
export function OrderList() {
  const t = useText();
  const orders = useStoreOrders();
  const me = useMe();
  const { money, time } = useStoreFormat();
  const [open, setOpen] = useState<string | null>(null);

  if (!orders.data || readFailed(orders))
    return <LoadState {...(orders.isError && { retry: orders.refetch })} />;
  if (orders.data.items.length === 0) return <EmptyState title={t("m43.orders.empty")} />;
  const manager = me.data?.permissions.includes("m43.store.manage") ?? false;
  const rows = [...orders.data.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <ul aria-label={t("m43.orders.label")} className="space-y-3">
      {rows.map((row) => (
        <li
          key={row.id}
          className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`m43-order-${row.id}`} className="font-semibold">
              {money(row.total, row.currency)}
            </h2>
            <Badge tone={STATUS_TONE[row.status]}>{t(`m43.orderStatus.${row.status}`)}</Badge>
          </div>
          <p className="text-body-sm text-text-secondary">{time(row.createdAt)}</p>
          <p className="break-all text-body-sm">
            {t("m43.orders.buyer", {
              email: manager ? row.buyerEmail : maskEmail(row.buyerEmail),
            })}
          </p>
          <Button
            variant="secondary"
            className="min-h-11"
            aria-expanded={open === row.id}
            aria-describedby={`m43-order-${row.id}`}
            onClick={() => setOpen(open === row.id ? null : row.id)}
          >
            {t(open === row.id ? "m43.orders.hide" : "m43.orders.open")}
          </Button>
          {open === row.id && <OrderDetail order={row} />}
          {manager && (row.status === "paid" || row.status === "fulfilled") && (
            <RefundButton order={row} />
          )}
        </li>
      ))}
    </ul>
  );
}
