import { PurchaseOrderStatusInputSchema, type PurchaseOrder } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useSetPurchaseOrderStatus } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { useProcurementWrite } from "./actionError";

export function OrderActions({
  order,
  canCancel,
}: {
  readonly order: PurchaseOrder;
  readonly canCancel: boolean;
}) {
  const t = useText();
  const update = useSetPurchaseOrderStatus();
  const { online, busy, error, setError, save } = useProcurementWrite();
  const [action, setAction] = useState<"issued" | "cancelled" | null>(null);
  const [invalid, setInvalid] = useState(false);
  const reason = useRef<HTMLTextAreaElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const canIssue = order.status === "draft";
  const canConfirm = action === "issued" ? canIssue : action === "cancelled" && canCancel;
  if (!canIssue && !canCancel && !action) return null;

  function open(next: "issued" | "cancelled", button: HTMLButtonElement) {
    trigger.current = button;
    setError(null);
    setInvalid(false);
    setAction(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canConfirm) return;
    const parsed = PurchaseOrderStatusInputSchema.safeParse({
      status: action,
      cancelReason: action === "cancelled" ? reason.current?.value.trim() : null,
    });
    if (!parsed.success) {
      setInvalid(true);
      reason.current?.focus();
      return;
    }
    void save(async () => {
      await update.mutateAsync({ purchaseOrderId: order.id, input: parsed.data });
      setAction(null);
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canIssue && (
          <Button
            className="min-h-14"
            aria-haspopup="dialog"
            disabled={!online || busy}
            onClick={(event) => open("issued", event.currentTarget)}
          >
            {t("m58.orderAction.issue")}
          </Button>
        )}
        {canCancel && (
          <Button
            variant="secondary"
            className="min-h-14"
            aria-haspopup="dialog"
            disabled={!online || busy}
            onClick={(event) => open("cancelled", event.currentTarget)}
          >
            {t("m58.orderAction.cancel")}
          </Button>
        )}
      </div>
      {!online && <p role="status">{t("m58.action.offline")}</p>}
      <Modal
        className="[&>div:first-child>button]:min-h-14 [&>div:first-child>button]:min-w-14"
        title={t(action === "cancelled" ? "m58.orderAction.cancel" : "m58.orderAction.issue")}
        open={action !== null}
        onOpenChange={(next) => {
          if (next || busy) return;
          setAction(null);
          requestAnimationFrame(() => trigger.current?.focus());
        }}
      >
        <form noValidate onSubmit={submit} className="space-y-3">
          {action === "cancelled" && (
            <Textarea
              ref={reason}
              label={t("m58.orderAction.cancelReason")}
              error={invalid ? t("m58.action.invalidField") : undefined}
              onChange={() => setInvalid(false)}
              disabled={!online || busy}
              maxLength={300}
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
    </div>
  );
}
