import { ShopSaleSchema, type ShopSale } from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useShopSales } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./ProductsTab";
import { TillSaleForm } from "./TillSaleForm";

const KIND_TONE: Readonly<Record<ShopSale["kind"], "neutral" | "warning">> = {
  sale: "neutral",
  return: "warning",
};

const PAYMENT_TONE: Readonly<Record<ShopSale["payment"], "info" | "neutral">> = {
  wallet: "info",
  cash: "neutral",
};

/**
 * Campus store till sales and returns (M55, `m55.store.manage` only).
 * Never renders staff profile ids, device ids, client ids or wallet entry ids (V-7).
 */
export function SalesTab() {
  const t = useText();
  const [kind, setKind] = useState<ShopSale["kind"] | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const salesFilter = kind === "" ? {} : { kind };
  const paging = usePageState(JSON.stringify(salesFilter));
  const sales = useShopSales({ ...salesFilter, ...pageOf(paging) });
  // The till works without a network: the sales that a customer may bring back are kept ready.
  const returnable = useShopSales({ kind: "sale", page: 1, pageSize: 100 });

  const options = [
    { value: "", label: t("m55.filter.allKinds") },
    ...ShopSaleSchema.shape.kind.options.map((value) => ({
      value,
      label: t(`m55.sale.kind.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m55.tab.sales")}</h2>
        <TillSaleForm sales={returnable.data?.items ?? []} onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m55.filter.kind")}
          options={options}
          value={kind}
          onChange={(event) => setKind(event.target.value as ShopSale["kind"] | "")}
        />
      </div>
      {!sales.data ? (
        <TimeQueryState query={sales} />
      ) : sales.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m55.tab.sales")} className="grid gap-2 sm:grid-cols-2">
          {sales.data.items.map((sale) => (
            <ShopSaleRow key={sale.id} sale={sale} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={sales.data} loading={sales.isPlaceholderData} />
    </section>
  );
}

function ShopSaleRow({ sale }: { readonly sale: ShopSale }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">
          {formatDateTime(sale.at, { locale: safeLocale, timeZone })}
        </h3>
        <span className="text-body-sm font-medium text-text-primary">
          {formatMoney(sale.total, sale.currency, safeLocale)}
        </span>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m55.sale.linesCount", { count: sale.lines.length })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge tone={KIND_TONE[sale.kind]}>{t(`m55.sale.kind.${camel(sale.kind)}`)}</Badge>
        <Badge tone={PAYMENT_TONE[sale.payment]}>
          {t(`m55.sale.payment.${camel(sale.payment)}`)}
        </Badge>
      </div>
    </li>
  );
}
