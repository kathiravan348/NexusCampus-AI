import { GoodsReceiptInputSchema, type GoodsReceipt, type PurchaseOrder } from "@nexus/contracts";
import { formatNumber, useText } from "@nexus/i18n";
import { useInventoryStores, useRecordGoodsReceipt } from "@nexus/services";
import { Button, EmptyState, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState } from "../m49/StaffPicker";
import { formField, formQuantity } from "../m57/actionError";
import { practicalTimeAsUtc } from "../m89/PracticalTab";
import { focusInvalidField, useDateTime, useProcurementWrite } from "./actionError";

export function ReceiptForm({
  order,
  receipts,
}: {
  readonly order: PurchaseOrder;
  readonly receipts: readonly GoodsReceipt[];
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const { safeLocale } = useDateTime();
  const stores = useInventoryStores();
  const record = useRecordGoodsReceipt();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [editableLines, setEditableLines] = useState<ReadonlySet<number> | null>(null);
  const [invalid, setInvalid] = useState<string | null>(null);
  const activeStores = readFailed(stores)
    ? []
    : (stores.data?.items.filter(({ active }) => active) ?? []);
  const accepted = new Map<number, number>();
  for (const receipt of receipts) {
    for (const line of receipt.lines) {
      accepted.set(line.lineNo, (accepted.get(line.lineNo) ?? 0) + line.acceptedQuantity);
    }
  }
  const lines = order.lines.map((line) => ({
    ...line,
    outstanding: Math.max(0, line.quantity - (accepted.get(line.lineNo) ?? 0)),
  }));
  const canRecord =
    ["issued", "partially_received"].includes(order.status) &&
    lines.some(({ outstanding }) => outstanding > 0);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editableLines || !canRecord) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const storeId = formField(data, "storeId");
    const receivedAt = practicalTimeAsUtc(formField(data, "receivedAt"), timeZone);
    const entries = lines
      .filter(({ lineNo }) => editableLines.has(lineNo))
      .map(({ lineNo, outstanding }) => ({
        lineNo,
        outstanding,
        receivedQuantity: formQuantity(formField(data, `${lineNo}-receivedQuantity`)),
        acceptedQuantity: formQuantity(formField(data, `${lineNo}-acceptedQuantity`)),
        rejectionNote: formField(data, `${lineNo}-rejectionNote`) || null,
      }))
      .filter(
        ({ receivedQuantity, acceptedQuantity, rejectionNote }) =>
          receivedQuantity !== 0 || acceptedQuantity !== 0 || rejectionNote !== null,
      );
    const excess = entries.find(
      ({ receivedQuantity, outstanding }) => receivedQuantity > outstanding,
    );
    const parsed = GoodsReceiptInputSchema.safeParse({
      storeId,
      purchaseOrderId: order.id,
      receivedAt,
      lines: entries.map(({ lineNo, receivedQuantity, acceptedQuantity, rejectionNote }) => ({
        lineNo,
        receivedQuantity,
        acceptedQuantity,
        rejectionNote,
      })),
    });
    const invalidStore = !activeStores.some(({ id }) => id === storeId);
    const invalidDate = !receivedAt || Date.parse(receivedAt) > Date.now();
    if (invalidStore || invalidDate || excess || !parsed.success) {
      const issues = [
        ...(invalidStore ? [{ path: ["storeId"] }] : []),
        ...(invalidDate ? [{ path: ["receivedAt"] }] : []),
        ...(excess ? [{ path: [`${excess.lineNo}-receivedQuantity`] }] : []),
        ...(parsed.success ? [] : parsed.error.issues),
      ];
      const field = focusInvalidField(form, issues, ([name, index, property]) =>
        name === "lines" && typeof index === "number"
          ? `${entries[index]?.lineNo}-${String(property)}`
          : String(name),
      );
      setInvalid(field);
      setError(field ? null : "m58.action.invalid");
      return;
    }
    setInvalid(null);
    void save(async () => {
      await record.mutateAsync(parsed.data);
      setEditableLines(null);
    });
  }

  const fieldError = (name: string) =>
    invalid === name ? t("m58.action.invalidField") : undefined;
  const disabled = !online || busy;
  return (
    <div className="space-y-2">
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        title={t("m58.receiptAction.record")}
        description={t("m58.receiptAction.stockNote")}
        open={editableLines !== null}
        onOpenChange={(next) => {
          if (busy) return;
          setInvalid(null);
          setError(null);
          setEditableLines(
            next
              ? new Set(
                  lines.filter(({ outstanding }) => outstanding > 0).map(({ lineNo }) => lineNo),
                )
              : null,
          );
        }}
        trigger={
          canRecord && (
            <Button className="min-h-14" disabled={disabled}>
              {t("m58.receiptAction.record")}
            </Button>
          )
        }
      >
        <form noValidate onSubmit={submit} onChange={() => setInvalid(null)} className="space-y-3">
          {!stores.data || readFailed(stores) ? (
            <TimeQueryState query={stores} />
          ) : activeStores.length === 0 ? (
            <EmptyState title={t("m58.receiptAction.noStores")} />
          ) : (
            <Select
              name="storeId"
              className="min-h-14"
              label={t("m58.receiptAction.store")}
              options={[
                { value: "", label: t("common.selectOption") },
                ...activeStores.map(({ id, name }) => ({ value: id, label: name })),
              ]}
              disabled={disabled}
              error={fieldError("storeId")}
              required
            />
          )}
          <Input
            name="receivedAt"
            className="min-h-14"
            type="datetime-local"
            label={t("m58.receiptAction.receivedAt", { timeZone })}
            disabled={disabled}
            error={fieldError("receivedAt")}
            required
          />
          {lines.map(({ lineNo, description, outstanding }) => (
            <fieldset
              key={lineNo}
              disabled={disabled || !editableLines?.has(lineNo)}
              className="min-w-0 space-y-2 rounded-md border border-border-default p-3"
            >
              <legend className="max-w-full break-words text-body-sm font-semibold">
                {description}
              </legend>
              <p className="text-body-sm text-text-secondary">
                {t("m58.receiptAction.outstanding", {
                  quantity: formatNumber(outstanding, safeLocale),
                })}
              </p>
              {editableLines?.has(lineNo) && (
                <>
                  <Input
                    name={`${lineNo}-receivedQuantity`}
                    className="min-h-14"
                    label={t("m58.receiptAction.receivedQuantity")}
                    type="number"
                    min={0}
                    max={outstanding}
                    step={1}
                    defaultValue={0}
                    error={fieldError(`${lineNo}-receivedQuantity`)}
                    required
                  />
                  <Input
                    name={`${lineNo}-acceptedQuantity`}
                    className="min-h-14"
                    label={t("m58.receiptAction.acceptedQuantity")}
                    type="number"
                    min={0}
                    max={outstanding}
                    step={1}
                    defaultValue={0}
                    error={fieldError(`${lineNo}-acceptedQuantity`)}
                    required
                  />
                  <Textarea
                    name={`${lineNo}-rejectionNote`}
                    label={t("m58.receiptAction.rejectionNote")}
                    maxLength={300}
                    error={fieldError(`${lineNo}-rejectionNote`)}
                  />
                </>
              )}
            </fieldset>
          ))}
          {!online && <p role="status">{t("m58.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button
            type="submit"
            className="min-h-14"
            disabled={disabled || !canRecord || activeStores.length === 0}
          >
            {t("common.save")}
          </Button>
        </form>
      </Modal>
      {canRecord && !online && <p role="status">{t("m58.action.offline")}</p>}
    </div>
  );
}
