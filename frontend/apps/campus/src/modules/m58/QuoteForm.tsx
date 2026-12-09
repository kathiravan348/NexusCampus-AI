import { VendorQuoteInputSchema, type PurchaseRequisition, type Vendor } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useRecordVendorQuote } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { majorToMinor } from "../m18/PaymentsTab";
import { formField, formQuantity } from "../m57/actionError";
import { focusInvalidField, useProcurementWrite } from "./actionError";

export function QuoteForm({
  requisition,
  vendorsById,
}: {
  readonly requisition: PurchaseRequisition;
  readonly vendorsById: ReadonlyMap<string, Vendor>;
}) {
  const t = useText();
  const record = useRecordVendorQuote();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [open, setOpen] = useState(false);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const vendors = [...vendorsById.values()].filter(({ status }) => status === "active");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requisition.status !== "approved") return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const vendorId = formField(data, "vendor");
    const parsed = VendorQuoteInputSchema.safeParse({
      requisitionId: requisition.id,
      vendorId,
      quoteRef: formField(data, "reference"),
      validUntil: formField(data, "validUntil"),
      lines: requisition.lines.map(({ lineNo }) => {
        const leadTime = formField(data, `${lineNo}-lead`);
        return {
          lineNo,
          unitPrice: majorToMinor(formField(data, `${lineNo}-price`), requisition.currency),
          leadTimeDays: leadTime ? formQuantity(leadTime) : null,
        };
      }),
    });
    if (!parsed.success || !vendors.some(({ id }) => id === vendorId)) {
      const issues = parsed.success ? [{ path: ["vendorId"] }] : parsed.error.issues;
      const field = focusInvalidField(form, issues, ([field, index, property]) => {
        if (field === "vendorId") return "vendor";
        if (field === "quoteRef") return "reference";
        if (field !== "lines") return String(field);
        const line = typeof index === "number" ? requisition.lines[index] : undefined;
        if (!line) return "";
        return `${line.lineNo}-${property === "unitPrice" ? "price" : "lead"}`;
      });
      setInvalidField(field);
      setError(field ? null : "m58.action.invalid");
      return;
    }
    setInvalidField(null);
    void save(async () => {
      await record.mutateAsync(parsed.data);
      setOpen(false);
    });
  }

  const fieldError = (name: string) =>
    invalidField === name ? t("m58.action.invalidField") : undefined;

  return (
    <Modal
      className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
      title={t("m58.quoteForm.record")}
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setError(null);
        setInvalidField(null);
        setOpen(next);
      }}
      trigger={
        <Button variant="secondary" className="min-h-14" disabled={!online || !vendors.length}>
          {t("m58.quoteForm.record")}
        </Button>
      }
    >
      <form
        noValidate
        onSubmit={submit}
        onChange={() => setInvalidField(null)}
        className="space-y-3"
      >
        <fieldset disabled={busy || !online} className="min-w-0 space-y-3">
          <Select
            name="vendor"
            label={t("m58.quoteForm.vendor")}
            error={fieldError("vendor")}
            className="min-h-14"
            options={[
              { value: "", label: t("common.selectOption") },
              ...vendors.map(({ id, name }) => ({ value: id, label: name })),
            ]}
            required
          />
          <Input
            name="reference"
            label={t("m58.quoteForm.reference")}
            error={fieldError("reference")}
            maxLength={60}
            className="min-h-14"
            required
          />
          <Input
            name="validUntil"
            label={t("m58.quoteForm.validUntil")}
            error={fieldError("validUntil")}
            type="date"
            className="min-h-14"
            required
          />
          {requisition.lines.map(({ lineNo, description }) => (
            <fieldset
              key={lineNo}
              className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
            >
              <legend className="max-w-full break-words text-body-sm font-semibold">
                {description}
              </legend>
              <Input
                name={`${lineNo}-price`}
                label={t("m58.quoteForm.unitPrice", { currency: requisition.currency })}
                error={fieldError(`${lineNo}-price`)}
                inputMode="decimal"
                className="min-h-14"
                required
              />
              <Input
                name={`${lineNo}-lead`}
                label={t("m58.quoteForm.leadTime")}
                error={fieldError(`${lineNo}-lead`)}
                type="number"
                min={0}
                max={365}
                className="min-h-14"
              />
            </fieldset>
          ))}
        </fieldset>
        {!online && <p role="status">{t("m58.action.offline")}</p>}
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <Button type="submit" className="min-h-14" disabled={!online || busy}>
          {t("common.save")}
        </Button>
      </form>
    </Modal>
  );
}
