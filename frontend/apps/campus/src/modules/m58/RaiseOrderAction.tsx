import type {
  ProcurementQuoteComparison,
  PurchaseOrder,
  Vendor,
  VendorQuote,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { usePurchaseOrders, useRaisePurchaseOrder } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { readFailed } from "../m35/MasteryList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useProcurementWrite } from "./actionError";

export function RaiseOrderAction({
  requisitionId,
  quotes,
  comparisons,
  vendorsById,
  today,
  quoteLabel,
  onRaised,
}: {
  readonly requisitionId: string;
  readonly quotes: readonly VendorQuote[];
  readonly comparisons: readonly ProcurementQuoteComparison[];
  readonly vendorsById: ReadonlyMap<string, Vendor>;
  readonly today: string;
  readonly quoteLabel: (quoteId: string) => string;
  readonly onRaised: (order: PurchaseOrder) => void;
}) {
  const t = useText();
  const orders = usePurchaseOrders();
  const raise = useRaisePurchaseOrder();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState("");

  if (quotes.length === 0) return null;
  if (!orders.data || readFailed(orders)) return <TimeQueryState query={orders} />;
  if (
    orders.data.items.some(
      (row) => row.requisitionId === requisitionId && row.status !== "cancelled",
    )
  ) {
    return null;
  }
  if (comparisons.some(({ decision }) => decision === "pending")) {
    return (
      <p className="text-body-sm text-text-secondary">{t("m58.orderAction.pendingComparison")}</p>
    );
  }

  const eligible = quotes.filter(
    ({ id, validUntil, vendorId }) =>
      validUntil >= today &&
      vendorsById.get(vendorId)?.status === "active" &&
      comparisons.every((comparison) => {
        if (comparison.decision === "accepted") return comparison.recommendedQuoteId === id;
        if (comparison.decision === "overridden") return comparison.chosenQuoteId === id;
        return true;
      }),
  );
  if (eligible.length === 0) return null;
  const quoteId = eligible.length === 1 ? eligible[0]?.id : selectedId;
  const canConfirm = eligible.some(({ id }) => id === quoteId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm || !quoteId || !open) return;
    void save(async () => {
      const order = await raise.mutateAsync({ requisitionId, vendorQuoteId: quoteId });
      setOpen(false);
      onRaised(order);
    });
  }

  return (
    <div className="space-y-2">
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        title={t("m58.orderAction.raise")}
        open={open}
        onOpenChange={(next) => {
          if (busy) return;
          setSelectedId("");
          setError(null);
          setOpen(next);
        }}
        trigger={
          <Button className="min-h-14" disabled={!online || busy}>
            {t("m58.orderAction.raise")}
          </Button>
        }
      >
        <form onSubmit={submit} className="space-y-3">
          {eligible.length === 1 && quoteId ? (
            <p className="break-words text-body-sm">
              {t("m58.orderAction.quote")} {quoteLabel(quoteId)}
            </p>
          ) : (
            <Select
              className="min-h-14"
              label={t("m58.orderAction.quote")}
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              options={[
                { value: "", label: t("common.selectOption") },
                ...eligible.map(({ id }) => ({ value: id, label: quoteLabel(id) })),
              ]}
              disabled={!online || busy}
              required
            />
          )}
          {!online && <p role="status">{t("m58.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <Button type="submit" className="min-h-14" disabled={!online || busy || !canConfirm}>
            {t("m58.action.confirm")}
          </Button>
        </form>
      </Modal>
      {!online && <p role="status">{t("m58.action.offline")}</p>}
    </div>
  );
}
