import type { StoreOrder } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useRefundOrder } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useStoreFormat } from "./ProductList";

/**
 * Refund a paid or fulfilled order in full (NEX-310, D110) after a confirm with the total. Only the demo provider can
 * refund in the prototype; other providers answer with a fixed "not available yet" text. No card or bank data is
 * shown or sent. Online only.
 */
export function RefundButton({ order }: { order: StoreOrder }) {
  const t = useText();
  const prefix = useId();
  const online = useOnline();
  const { money } = useStoreFormat();
  const refund = useRefundOrder();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function go() {
    setAsking(false);
    setError(null);
    try {
      await refund.mutateAsync({ orderId: order.id });
    } catch (err) {
      const conflict = err instanceof ApiRequestError && err.status === 409;
      const provider =
        conflict && (err.error.details ?? []).some((detail) => detail.path === "provider");
      setError(
        provider ? "m43.refund.provider" : conflict ? "m43.refund.conflict" : "m43.action.failed",
      );
    }
  }

  return (
    <div className="space-y-2">
      {asking ? (
        <div
          role="group"
          aria-labelledby={prefix + "ask"}
          className="flex flex-wrap items-center gap-2"
        >
          <p id={prefix + "ask"} className="text-body-sm text-text-primary">
            {t("m43.refund.confirm", { total: money(order.total, order.currency) })}
          </p>
          <Button className="min-h-11" onClick={() => void go()}>
            {t("m43.refund.yes")}
          </Button>
          <Button variant="secondary" className="min-h-11" onClick={() => setAsking(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!online || refund.isPending}
          onClick={() => setAsking(true)}
        >
          {refund.isPending ? t("m43.action.saving") : t("m43.refund.open")}
        </Button>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m43.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
