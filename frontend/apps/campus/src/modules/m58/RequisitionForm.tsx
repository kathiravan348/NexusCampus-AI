import { PurchaseRequisitionInputSchema, type PurchaseRequisition } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCreateRequisition, useLocaleSettings, useStockItems } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { majorToMinor } from "../m18/PaymentsTab";
import { readFailed } from "../m35/MasteryList";
import { formField, formQuantity } from "../m57/actionError";
import { focusInvalidField, useProcurementWrite } from "./actionError";

function StockItemPicker({ line }: { readonly line: string }) {
  const t = useText();
  const items = useStockItems();
  if (!items.data || readFailed(items) || !items.data.items.length) return null;
  return (
    <Select
      name={`${line}-stock`}
      label={t("m58.requisitionForm.stockItem")}
      className="min-h-14"
      options={[
        { value: "", label: t("common.optional") },
        ...items.data.items.map((item) => ({ value: item.id, label: item.name })),
      ]}
    />
  );
}

export function RequisitionForm({
  canReadStock,
  onCreated,
}: {
  readonly canReadStock: boolean;
  readonly onCreated: (requisition: PurchaseRequisition) => void;
}) {
  const t = useText();
  const localeSettings = useLocaleSettings();
  const create = useCreateRequisition();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<string[]>([]);
  const [editedCurrency, setEditedCurrency] = useState<string | null>(null);
  const [invalidField, setInvalidField] = useState<string | null>(null);
  const addLine = useRef<HTMLButtonElement>(null);
  const currency =
    editedCurrency ?? (readFailed(localeSettings) ? "" : (localeSettings.data?.currency ?? ""));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const parsed = PurchaseRequisitionInputSchema.safeParse({
      purpose: formField(data, "purpose"),
      currency,
      lines: lines.map((line, index) => ({
        lineNo: index + 1,
        stockItemId: formField(data, `${line}-stock`) || null,
        description: formField(data, `${line}-description`),
        quantity: formQuantity(formField(data, `${line}-quantity`)),
        estimatedUnitCost: majorToMinor(formField(data, `${line}-cost`), currency),
      })),
    });
    if (!parsed.success) {
      const field = focusInvalidField(form, parsed.error.issues, ([field, index, property]) => {
        if (field !== "lines") return String(field);
        const line = typeof index === "number" ? lines[index] : undefined;
        if (!line) return "";
        if (property === "estimatedUnitCost") return `${line}-cost`;
        return `${line}-${String(property)}`;
      });
      setInvalidField(field);
      setError(field ? null : "m58.action.invalid");
      return;
    }
    setInvalidField(null);
    void save(async () => {
      const requisition = await create.mutateAsync(parsed.data);
      setOpen(false);
      onCreated(requisition);
    });
  }

  const fieldError = (name: string) =>
    invalidField === name ? t("m58.action.invalidField") : undefined;

  return (
    <Modal
      className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
      title={t("m58.requisitionForm.new")}
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        if (next) {
          setError(null);
          setInvalidField(null);
          setEditedCurrency(null);
          setLines([crypto.randomUUID()]);
        }
        setOpen(next);
      }}
      trigger={
        <Button className="min-h-14" disabled={!online}>
          {t("m58.requisitionForm.new")}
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
          <Textarea
            name="purpose"
            label={t("m58.requisitionForm.purpose")}
            error={fieldError("purpose")}
            maxLength={500}
            required
          />
          <Input
            name="currency"
            label={t("m58.requisitionForm.currency")}
            error={fieldError("currency")}
            maxLength={3}
            value={currency}
            onChange={(event) => setEditedCurrency(event.target.value.toUpperCase())}
            className="min-h-14"
            required
          />
          {lines.map((line, index) => (
            <fieldset
              key={line}
              className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
            >
              <legend className="text-body-sm font-semibold">
                {t("m58.requisitionForm.line", { number: index + 1 })}
              </legend>
              <Input
                name={`${line}-description`}
                label={t("m58.requisitionForm.description")}
                error={fieldError(`${line}-description`)}
                maxLength={300}
                className="min-h-14"
                required
              />
              {canReadStock && <StockItemPicker line={line} />}
              <Input
                name={`${line}-quantity`}
                label={t("m58.requisitionForm.quantity")}
                error={fieldError(`${line}-quantity`)}
                type="number"
                min={1}
                max={100000}
                className="min-h-14"
                required
              />
              <Input
                name={`${line}-cost`}
                label={t("m58.requisitionForm.unitCost")}
                error={fieldError(`${line}-cost`)}
                inputMode="decimal"
                className="min-h-14"
                required
              />
              <Button
                type="button"
                variant="secondary"
                className="min-h-14"
                disabled={lines.length === 1}
                onClick={() => {
                  setLines((current) => current.filter((id) => id !== line));
                  requestAnimationFrame(() => addLine.current?.focus());
                }}
              >
                {t("m58.requisitionForm.removeLine")}
              </Button>
            </fieldset>
          ))}
          <Button
            ref={addLine}
            type="button"
            variant="secondary"
            className="min-h-14"
            disabled={lines.length >= 50}
            onClick={(event) => {
              const form = event.currentTarget.form;
              const line = crypto.randomUUID();
              setLines((current) => [...current, line]);
              requestAnimationFrame(() => {
                const description = form?.elements.namedItem(`${line}-description`);
                if (description instanceof HTMLElement) description.focus();
              });
            }}
          >
            {t("m58.requisitionForm.addLine")}
          </Button>
        </fieldset>
        {!online && <p role="status">{t("m58.action.offline")}</p>}
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <Button type="submit" className="min-h-14" disabled={busy || !online}>
          {t("common.save")}
        </Button>
      </form>
    </Modal>
  );
}
