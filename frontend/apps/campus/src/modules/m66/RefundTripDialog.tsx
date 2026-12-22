import type { Trip, TripPayment } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useRefundTrip } from "@nexus/services";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { m66ErrorKey, useM66Permission } from "./actionError";
import { ActionModal } from "./ConsentPaymentDialogs";
import { RiskFooter as Footer } from "./RiskDialogs";

interface RefundTripProps {
  readonly trip: Trip;
  /** Every payment of the trip. */
  readonly payments: readonly TripPayment[];
  readonly refundedPaymentIds: ReadonlySet<string>;
  readonly onRefunded: (count: number) => void;
}

function RefundTripForm({
  trip,
  payments,
  refundedPaymentIds,
  onRefunded,
  onClose,
}: RefundTripProps & { readonly onClose: () => void }) {
  const t = useText();
  const online = useOnline();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const refundTrip = useRefundTrip();
  const [error, setError] = useState<MessageKey | null>(null);
  const due = payments.filter((row) => row.method === "wallet" && !refundedPaymentIds.has(row.id));
  const onlineCount = payments.filter((row) => row.method === "online").length;
  const totals = new Map<string, number>();
  for (const row of due) totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.amount);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m66.action.offline");
    setError(null);
    try {
      const run = await refundTrip.mutateAsync({ tripId: trip.id });
      onClose();
      onRefunded(run.refunds.filter((row) => !refundedPaymentIds.has(row.tripPaymentId)).length);
    } catch (err) {
      setError(m66ErrorKey(err, { conflictKey: "m66.refund.conflict" }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <p className="font-semibold text-text-primary">{trip.title}</p>
      <p className="text-body-sm text-text-primary">
        {t("m66.refund.description", { count: due.length })}
      </p>
      {[...totals].map(([currency, amount]) => (
        <p key={currency} className="font-semibold text-text-primary">
          {t("m66.refund.total", { amount: formatMoney(amount, currency, safeLocale) })}
        </p>
      ))}
      {onlineCount > 0 && (
        <p className="text-body-sm text-text-secondary">
          {t("m66.refund.onlineNote", { count: onlineCount })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Footer
        online={online}
        pending={refundTrip.isPending}
        submitKey="m66.refund.submit"
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only refund of all wallet payments of one cancelled trip (`m66.trips.manage`). */
export function RefundTripDialog(props: RefundTripProps) {
  const canManage = useM66Permission("m66.trips.manage");
  const due = props.payments.some(
    (row) => row.method === "wallet" && !props.refundedPaymentIds.has(row.id),
  );
  if (!canManage || props.trip.status !== "cancelled" || !due) return null;
  return (
    <ActionModal labelKey="m66.refund.open" titleKey="m66.refund.open">
      {(close) => <RefundTripForm {...props} onClose={close} />}
    </ActionModal>
  );
}
