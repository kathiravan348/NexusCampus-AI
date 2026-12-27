import {
  ShopOrderStatusSchema,
  type ShopOrder,
  type ShopOrderPayment,
  type ShopOrderStatus,
} from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useShopOrders } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM55Permission } from "./actionError";
import { OrderActions } from "./OrderActions";
import { OrderDialog } from "./OrderDialog";
import { card, ShopVariantLabelsProvider, useVariantLabel } from "./ProductsTab";

const STATUS_TONE: Readonly<
  Record<ShopOrderStatus, "neutral" | "info" | "brand" | "success" | "danger">
> = {
  placed: "neutral",
  paid: "info",
  ready: "brand",
  collected: "success",
  cancelled: "danger",
};

const PAYMENT_TONE: Readonly<Record<ShopOrderPayment, "info" | "brand" | "neutral">> = {
  wallet: "info",
  online: "brand",
  cash_on_collection: "neutral",
};

/**
 * Campus store orders (M55, `m55.order.create` or `m55.store.manage`).
 * Never renders `providerReference`, `walletEntryId` or `placedByPersonId` (V-2, V-7).
 * Variant labels load only when a row is opened.
 */
export function OrdersTab() {
  const t = useText();
  const online = useOnline();
  const hasOrderCreate = useM55Permission("m55.order.create");
  const hasStoreManage = useM55Permission("m55.store.manage");
  const canOrder = hasOrderCreate || hasStoreManage;
  const [status, setStatus] = useState<ShopOrderStatus | "">("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const ordersFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(ordersFilter));
  const orders = useShopOrders({ ...ordersFilter, ...pageOf(paging) });

  const options = [
    { value: "", label: t("m55.filter.allStatuses") },
    ...ShopOrderStatusSchema.options.map((value) => ({
      value,
      label: t(`m55.order.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m55.tab.orders")}</h2>
        <OrderDialog onNotice={setNotice} />
      </div>
      {canOrder && !online && (
        <p className="text-body-sm text-text-secondary">{t("m55.action.offline")}</p>
      )}
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m55.filter.status")}
          options={options}
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as ShopOrderStatus | "");
            setExpandedId(null);
          }}
        />
      </div>
      {!orders.data ? (
        <TimeQueryState query={orders} />
      ) : orders.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m55.tab.orders")} className="space-y-3">
          {orders.data.items.map((order) => {
            const open = expandedId === order.id;
            return (
              <OrderCard
                key={order.id}
                order={order}
                open={open}
                onToggle={() => setExpandedId(open ? null : order.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={orders.data} loading={orders.isPlaceholderData} />
    </section>
  );
}

function OrderCard({
  order,
  open,
  onToggle,
  onNotice,
}: {
  readonly order: ShopOrder;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", order.learnerId ?? "");
  const recipient = order.learnerId === null ? t("m55.order.forMe") : learnerName;
  const itemCount = order.lines.reduce((sum, line) => sum + line.quantity, 0);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{recipient}</h3>
        <span className="text-body-sm font-medium text-text-primary">
          {formatMoney(order.total, order.currency, safeLocale)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>{t("m55.order.itemCount", { count: itemCount })}</span>
        <span>{formatDate(order.createdAt, { locale: safeLocale, timeZone })}</span>
        {order.collectedAt !== null && (
          <span>
            {t("m55.order.collectedOn", {
              date: formatDate(order.collectedAt, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Badge tone={PAYMENT_TONE[order.payment]}>
            {t(`m55.order.payment.${camel(order.payment)}`)}
          </Badge>
          <Badge tone={STATUS_TONE[order.status]}>
            {t(`m55.order.status.${camel(order.status)}`)}
          </Badge>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t(open ? "m55.order.hideItems" : "m55.order.showItems")}
        </Button>
      </div>
      <OrderActions order={order} onNotice={onNotice} />
      {open && <OrderLinesList order={order} />}
    </li>
  );
}

function OrderLinesList({ order }: { readonly order: ShopOrder }) {
  return (
    <ShopVariantLabelsProvider>
      <ul className="space-y-1 border-t border-border-default pt-2 text-body-sm text-text-primary">
        {order.lines.map((line) => (
          <OrderLineRow
            key={line.variantId}
            variantId={line.variantId}
            quantity={line.quantity}
            unitPrice={line.unitPrice}
            currency={order.currency}
          />
        ))}
      </ul>
    </ShopVariantLabelsProvider>
  );
}

function OrderLineRow({
  variantId,
  quantity,
  unitPrice,
  currency,
}: {
  readonly variantId: string;
  readonly quantity: number;
  readonly unitPrice: number;
  readonly currency: string;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const label = useVariantLabel(variantId);

  return (
    <li className="flex flex-wrap justify-between gap-2">
      <span>{label}</span>
      <span className="font-medium">
        {t("m55.order.lineQtyPrice", {
          quantity,
          price: formatMoney(unitPrice, currency, safeLocale),
        })}
      </span>
    </li>
  );
}
