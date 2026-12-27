import type { FeeInvoice } from "@nexus/contracts";
import { formatDate, formatMoney, useText } from "@nexus/i18n";
import { Checkbox } from "@nexus/ui-core";

export interface PaymentInvoicesProps {
  readonly invoices: readonly FeeInvoice[];
  readonly selectedIds: readonly string[];
  readonly locale: string;
  /** What is left to pay of the chosen invoices, as money; `null` while none is chosen. */
  readonly balance: string | null;
  /** Shown in place of the invoices, e.g. while they load. */
  readonly note: string | null;
  readonly error: string | undefined;
  readonly onToggle: (invoiceId: string, checked: boolean) => void;
}

/** The open invoices that a payment is for. */
export function PaymentInvoices(props: PaymentInvoicesProps) {
  const { invoices, selectedIds, locale, balance, note, error, onToggle } = props;
  const t = useText();
  return (
    <fieldset className="space-y-2" aria-describedby={error ? "m18-inv" : undefined}>
      <legend className="text-label font-sans font-semibold text-text-primary rtl:tracking-normal">
        {t("m18.recordDialog.invoices")}
      </legend>
      <div className="space-y-2">
        {invoices.map((inv) => {
          const due = formatDate(inv.dueOn, { locale });
          const left = formatMoney(inv.total - inv.paid, inv.currency, locale);
          return (
            <Checkbox
              key={inv.id}
              label={`${inv.invoiceNumber} · ${due} · ${left}`}
              checked={selectedIds.includes(inv.id)}
              onCheckedChange={(checked) => onToggle(inv.id, checked === true)}
            />
          );
        })}
      </div>
      {note !== null && (
        <p role="status" className="text-body-sm text-text-muted">
          {note}
        </p>
      )}
      {balance !== null && (
        <p className="font-mono text-number-sm text-text-secondary tabular-nums">
          {t("m18.recordDialog.selectedBalance", { amount: balance })}
        </p>
      )}
      {error && (
        <p id="m18-inv" role="alert" className="text-body-sm text-danger-text">
          {error}
        </p>
      )}
    </fieldset>
  );
}
