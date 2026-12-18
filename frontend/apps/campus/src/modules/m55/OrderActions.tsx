import type { ShopOrder } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelShopOrder, useSetShopOrderStatus } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m55ErrorKey, useM55Permission } from "./actionError";

/**
 * Online-only order actions (M55):
 * - Cancel: on `placed` for `m55.order.create` or `m55.store.manage`; on `paid` for `m55.store.manage`.
 * - Mark ready / Mark collected: `m55.store.manage` only.
 */
export function OrderActions({
  order,
  onNotice,
}: {
  readonly order: ShopOrder;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM55Permission("m55.store.manage");
  const canOrder = useM55Permission("m55.order.create");
  const cancelOrder = useCancelShopOrder();
  const setStatus = useSetShopOrderStatus();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState<MessageKey | null>(null);
  const [statusError, setStatusError] = useState<MessageKey | null>(null);

  const canCancel =
    (order.status === "placed" && (canOrder || canManage)) ||
    (order.status === "paid" && canManage);
  const canMarkReady =
    canManage &&
    (order.status === "paid" ||
      (order.status === "placed" && order.payment === "cash_on_collection"));
  const canMarkCollected = canManage && order.status === "ready";

  if (!canCancel && !canMarkReady && !canMarkCollected) return null;

  const busy = cancelOrder.isPending || setStatus.isPending;

  async function handleStatus(status: "ready" | "collected") {
    if (!online) {
      setStatusError("m55.action.offline");
      return;
    }
    setStatusError(null);
    try {
      await setStatus.mutateAsync({ orderId: order.id, input: { status } });
      onNotice(status === "ready" ? "m55.order.markedReady" : "m55.order.markedCollected");
    } catch (err) {
      setStatusError(m55ErrorKey(err));
    }
  }

  async function confirmCancel() {
    if (!online) {
      setCancelError("m55.action.offline");
      return;
    }
    setCancelError(null);
    try {
      await cancelOrder.mutateAsync({ orderId: order.id });
      setCancelOpen(false);
      onNotice("m55.order.cancelled");
    } catch (err) {
      setCancelError(m55ErrorKey(err));
    }
  }

  const walletRefund = order.status === "paid" && order.payment === "wallet";

  return (
    <div className="space-y-2 pt-1">
      <div className="flex flex-wrap gap-2">
        {canMarkReady && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() => void handleStatus("ready")}
          >
            {t("m55.order.markReady")}
          </Button>
        )}
        {canMarkCollected && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() => void handleStatus("collected")}
          >
            {t("m55.order.markCollected")}
          </Button>
        )}
        {canCancel && (
          <Modal
            open={cancelOpen}
            onOpenChange={(open) => {
              setCancelOpen(open);
              if (!open) setCancelError(null);
            }}
            trigger={
              <Button
                type="button"
                variant="danger"
                size="sm"
                className="min-h-11"
                disabled={!online || busy}
              >
                {t("m55.order.cancel.open")}
              </Button>
            }
            title={t("m55.order.cancel.title")}
            description={t(
              walletRefund ? "m55.order.cancel.walletNote" : "m55.order.cancel.confirm",
            )}
          >
            {cancelOpen && (
              <div className="space-y-4">
                {!online && (
                  <p className="text-body-sm text-text-secondary">{t("m55.action.offline")}</p>
                )}
                {cancelError && (
                  <p role="alert" className="text-body-sm text-danger-text">
                    {t(cancelError)}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    variant="secondary"
                    className="min-h-11"
                    disabled={cancelOrder.isPending}
                    onClick={() => setCancelOpen(false)}
                  >
                    {t("common.cancel")}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    className="min-h-11"
                    disabled={!online || cancelOrder.isPending}
                    onClick={() => void confirmCancel()}
                  >
                    {cancelOrder.isPending ? t("m55.action.saving") : t("m55.order.cancel.submit")}
                  </Button>
                </div>
              </div>
            )}
          </Modal>
        )}
      </div>
      {statusError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(statusError)}
        </p>
      )}
    </div>
  );
}
