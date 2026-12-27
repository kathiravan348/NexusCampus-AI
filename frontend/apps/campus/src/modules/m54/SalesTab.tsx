import {
  PosPaymentSchema,
  type PosPayment,
  type PosSale,
  type PosSaleRefund,
} from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { usePosSaleRefunds, usePosSales, useRecordPosSale } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./MenusTab";
import { RefundDialog } from "./RefundDialog";
import { TillSaleForm } from "./TillSaleForm";

const PAYMENT_TONE: Readonly<Record<PosPayment, "info" | "neutral" | "success">> = {
  wallet: "info",
  cash: "neutral",
  meal_plan: "success",
};

/**
 * Canteen till sales (M54, `m54.menu.manage` only).
 * Shows an allergy override as a badge only — never renders the override reason (V-2, V-7).
 */
export function SalesTab() {
  const t = useText();
  const [payment, setPayment] = useState<PosPayment | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const salesFilter = payment === "" ? {} : { payment };
  const paging = usePageState(JSON.stringify(salesFilter));
  const sales = usePosSales({ ...salesFilter, ...pageOf(paging) });
  const refunds = usePosSaleRefunds();
  const recordSale = useRecordPosSale();

  const options = [
    { value: "", label: t("m54.filter.allPayments") },
    ...PosPaymentSchema.options.map((value) => ({
      value,
      label: t(`m54.sale.payment.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m54.tab.sales")}</h2>
        <TillSaleForm record={recordSale} onNotice={setNotice} />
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
          label={t("m54.filter.payment")}
          options={options}
          value={payment}
          onChange={(event) => setPayment(event.target.value as PosPayment | "")}
        />
      </div>
      {!sales.data ? (
        <TimeQueryState query={sales} />
      ) : sales.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m54.tab.sales")} className="grid gap-2 sm:grid-cols-2">
          {sales.data.items.map((sale) => (
            <PosSaleRow
              key={sale.id}
              sale={sale}
              refunds={refunds.data?.items.filter((row) => row.saleId === sale.id) ?? null}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={sales.data} loading={sales.isPlaceholderData} />
    </section>
  );
}

function PosSaleRow({
  sale,
  refunds,
  onNotice,
}: {
  readonly sale: PosSale;
  /** `null` while the refunds are unknown: no badge and no refund button. */
  readonly refunds: readonly PosSaleRefund[] | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const resolvedName = usePatientName(
    sale.buyerKind === "staff" ? "staff" : "learner",
    sale.buyerRefId ?? "",
  );
  const buyer = sale.buyerKind === "guest" ? t("m54.sale.buyer.guest") : resolvedName;
  const time = formatDateTime(sale.at, { locale: safeLocale, timeZone });
  const refunded = (refunds ?? []).reduce((sum, row) => sum + row.total, 0);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{buyer}</h3>
        <span className="text-body-sm font-medium text-text-primary">
          {formatMoney(sale.total, sale.currency, safeLocale)}
        </span>
      </div>
      <p className="text-body-sm text-text-secondary">{time}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m54.sale.linesCount", { count: sale.lines.length })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge tone={PAYMENT_TONE[sale.payment]}>
          {t(`m54.sale.payment.${camel(sale.payment)}`)}
        </Badge>
        {sale.allergyOverride !== null && (
          <Badge tone="warning">{t("m54.sale.allergyOverride")}</Badge>
        )}
        {refunds !== null && refunds.length > 0 && (
          <Badge tone="danger">
            {refunds.some((row) => row.kind === "void")
              ? t("m54.refund.voided")
              : t("m54.refund.refunded", {
                  amount: formatMoney(refunded, sale.currency, safeLocale),
                })}
          </Badge>
        )}
      </div>
      {refunds !== null && (
        <RefundDialog
          sale={sale}
          refunds={refunds}
          saleName={`${buyer}, ${time}`}
          onNotice={onNotice}
        />
      )}
    </li>
  );
}
