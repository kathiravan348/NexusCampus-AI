import { VendorInvoiceInputSchema, type PurchaseOrder } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { usePurchaseOrders, useRecordVendorInvoice } from "@nexus/services";
import { Button, EmptyState, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { majorToMinor } from "../m18/PaymentsTab";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState } from "../m49/StaffPicker";
import { formField, formQuantity } from "../m57/actionError";
import { focusInvalidField, useProcurementWrite } from "./actionError";

export function InvoiceForm() {
  const t = useText();
  const orders = usePurchaseOrders();
  const record = useRecordVendorInvoice();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [open, setOpen] = useState(false);
  const [orderId, setOrderId] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const eligible = readFailed(orders)
    ? []
    : (orders.data?.items.filter(({ status }) =>
        ["issued", "partially_received", "received"].includes(status),
      ) ?? []);
  const order = eligible.find(({ id }) => id === orderId);

  function submit(event: FormEvent<HTMLFormElement>, current: PurchaseOrder | undefined) {
    event.preventDefault();
    if (!current || !open) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const amount = (name: string) => majorToMinor(formField(data, name), current.currency);
    const parsed = VendorInvoiceInputSchema.safeParse({
      purchaseOrderId: current.id,
      invoiceNumber: formField(data, "invoiceNumber"),
      invoiceDate: formField(data, "invoiceDate"),
      dueDate: formField(data, "dueDate"),
      taxAmount: amount("taxAmount"),
      lines: current.lines.map(({ lineNo }) => ({
        lineNo,
        quantity: formQuantity(formField(data, `${lineNo}-quantity`)),
        unitPrice: amount(`${lineNo}-unitPrice`),
      })),
    });
    if (!parsed.success) {
      const field = focusInvalidField(form, parsed.error.issues, ([name, index, property]) =>
        name === "lines" && typeof index === "number"
          ? `${current.lines[index]?.lineNo}-${String(property)}`
          : String(name),
      );
      setInvalid(field);
      setError(field ? null : "m58.action.invalid");
      return;
    }
    setInvalid(null);
    void save(async () => {
      await record.mutateAsync(parsed.data);
      setOpen(false);
    });
  }

  const fieldError = (name: string) =>
    invalid === name ? t("m58.action.invalidField") : undefined;
  const disabled = !online || busy;
  return (
    <div className="space-y-2">
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        title={t("m58.invoiceAction.record")}
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setOrderId("");
          setInvalid(null);
          setError(null);
          setOpen(next);
        }}
        trigger={
          <Button className="min-h-14" disabled={disabled}>
            {t("m58.invoiceAction.record")}
          </Button>
        }
      >
        <form
          noValidate
          onSubmit={(event) => submit(event, order)}
          onChange={() => setInvalid(null)}
          className="space-y-3"
        >
          {!orders.data || readFailed(orders) ? (
            <TimeQueryState query={orders} />
          ) : eligible.length === 0 ? (
            <EmptyState title={t("m58.invoiceAction.noOrders")} />
          ) : (
            <Select
              className="min-h-14"
              label={t("m58.invoiceAction.order")}
              value={orderId}
              options={[
                { value: "", label: t("common.selectOption") },
                ...eligible.map(({ id, number }) => ({ value: id, label: number })),
              ]}
              onChange={(event) => {
                setOrderId(event.target.value);
                setInvalid(null);
                setError(null);
              }}
              disabled={disabled}
              required
            />
          )}
          {order && (
            <div key={order.id} className="space-y-3">
              <Input
                name="invoiceNumber"
                className="min-h-14"
                label={t("m58.invoiceAction.number")}
                maxLength={60}
                disabled={disabled}
                error={fieldError("invoiceNumber")}
                required
              />
              <Input
                name="invoiceDate"
                className="min-h-14"
                type="date"
                label={t("m58.invoiceAction.date")}
                disabled={disabled}
                error={fieldError("invoiceDate")}
                required
              />
              <Input
                name="dueDate"
                className="min-h-14"
                type="date"
                label={t("m58.invoiceAction.dueDate")}
                disabled={disabled}
                error={fieldError("dueDate")}
                required
              />
              <Input
                name="taxAmount"
                className="min-h-14"
                inputMode="decimal"
                label={t("m58.invoiceAction.tax", { currency: order.currency })}
                defaultValue="0"
                disabled={disabled}
                error={fieldError("taxAmount")}
                required
              />
              {order.lines.map(({ lineNo, description }) => (
                <fieldset
                  key={lineNo}
                  disabled={disabled}
                  className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
                >
                  <legend className="max-w-full break-words text-body-sm font-semibold">
                    {description}
                  </legend>
                  <Input
                    name={`${lineNo}-quantity`}
                    className="min-h-14"
                    type="number"
                    min={0}
                    max={100000}
                    step={1}
                    label={t("m58.invoiceAction.quantity")}
                    error={fieldError(`${lineNo}-quantity`)}
                    required
                  />
                  <Input
                    name={`${lineNo}-unitPrice`}
                    className="min-h-14"
                    inputMode="decimal"
                    label={t("m58.invoiceAction.price", { currency: order.currency })}
                    error={fieldError(`${lineNo}-unitPrice`)}
                    required
                  />
                </fieldset>
              ))}
            </div>
          )}
          {!online && <p role="status">{t("m58.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-14" disabled={disabled || !order}>
            {t("common.save")}
          </Button>
        </form>
      </Modal>
      {!online && <p role="status">{t("m58.action.offline")}</p>}
    </div>
  );
}
