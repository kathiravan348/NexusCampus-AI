import type { FeeReceipt } from "@nexus/contracts";
import { formatDateTime, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { Paper } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { PAYMENT_METHOD_KEY } from "./PaymentsTab";
import "./receipt.css";

/** The printed receipt of one payment (NEX-807). Exists only while it is printed. */
export function ReceiptPaper({ receipt }: { readonly receipt: FeeReceipt }) {
  const t = useText();
  const { locale, logoUrl, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const { payment, lines, refunded } = receipt;
  const money = (value: number) => formatMoney(value, payment.currency, safeLocale);
  return (
    <Paper
      printOnly
      sensitive
      format="a4"
      heading={receipt.institutionName}
      logoUrl={logoUrl}
      locale={locale}
      className="fee-receipt"
    >
      <h1 className="text-page-title">{t("m18.receipt.title")}</h1>
      <dl>
        <dt>{t("m18.receipt.number")}</dt>
        <dd>{payment.receiptNumber}</dd>
        <dt>{t("m18.recordDialog.receivedAt")}</dt>
        <dd>{formatDateTime(payment.receivedAt, { locale: safeLocale, timeZone })}</dd>
        <dt>{t("m18.recordDialog.method")}</dt>
        <dd>{t(PAYMENT_METHOD_KEY[payment.method])}</dd>
        {payment.gatewayReference && (
          <>
            <dt>{t("m18.receipt.reference")}</dt>
            <dd>{payment.gatewayReference}</dd>
          </>
        )}
      </dl>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("m18.receipt.invoice")}</th>
            <th scope="col">{t("m18.recordDialog.learner")}</th>
            <th scope="col">{t("m18.setup.amount")}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.invoiceNumber}>
              <td>{line.invoiceNumber}</td>
              <td>{[line.learnerName, line.learnerNumber].filter(Boolean).join(" · ")}</td>
              <td>{line.amount === null ? "–" : money(line.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" colSpan={2}>
              {t("m18.receipt.total")}
            </th>
            <td>{money(payment.amount)}</td>
          </tr>
          {refunded > 0 && (
            <tr>
              <th scope="row" colSpan={2}>
                {t("m18.receipt.refunded")}
              </th>
              <td>{money(refunded)}</td>
            </tr>
          )}
        </tfoot>
      </table>
    </Paper>
  );
}
