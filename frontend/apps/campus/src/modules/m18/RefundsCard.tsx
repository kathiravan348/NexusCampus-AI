import type { FeeRefund, FeeRefundDecisionInput, FeeRefundStatus } from "@nexus/contracts";
import {
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useDecideFeeRefund } from "@nexus/services";
import { Badge, Card, type BadgeProps } from "@nexus/ui-core";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";

const REFUND_STATUS: Readonly<
  Record<FeeRefundStatus, readonly [MessageKey, NonNullable<BadgeProps["tone"]>]>
> = {
  requested: ["m18.refundStatus.requested", "warning"],
  approved: ["m18.refundStatus.approved", "info"],
  paid: ["m18.refundStatus.paid", "success"],
  rejected: ["m18.refundStatus.rejected", "danger"],
};

type Step = FeeRefundDecisionInput["status"];
const STEPS: Readonly<Record<FeeRefundStatus, readonly Step[]>> = {
  requested: ["approved", "rejected"],
  approved: ["paid", "rejected"],
  paid: [],
  rejected: [],
};
const STEP_TEXT: Readonly<Record<Step, readonly [label: MessageKey, text: MessageKey]>> = {
  approved: ["m18.refund.approve", "m18.refund.approveText"],
  rejected: ["m18.refund.reject", "m18.refund.rejectText"],
  paid: ["m18.refund.markPaid", "m18.refund.markPaidText"],
};

export interface RefundsCardProps {
  readonly refunds: readonly FeeRefund[];
  /** Currency and receipt number of each payment, by its id. */
  readonly payments: ReadonlyMap<
    string,
    { readonly currency: string; readonly receiptNumber: string }
  >;
  readonly fallbackCurrency: string | null;
  /** The viewer may decide on refunds. */
  readonly canManage: boolean;
}

/** Refunds with their next steps. The personal reason is never shown here (V-7). */
export function RefundsCard({ refunds, payments, fallbackCurrency, canManage }: RefundsCardProps) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const action = useOnlineAction();
  const decide = useDecideFeeRefund();

  return (
    <Card title={t("m18.plans.refundsTitle")}>
      <div className="space-y-3">
        {refunds.length === 0 ? (
          <p className="text-body-sm text-text-muted">{t("m18.plans.refundsEmpty")}</p>
        ) : (
          <ul className="space-y-2">
            {refunds.map((refund) => {
              const [statusKey, tone] = REFUND_STATUS[refund.status];
              const payment = payments.get(refund.paymentId);
              const currency = payment?.currency ?? fallbackCurrency;
              const amount = currency
                ? formatMoney(refund.amount, currency, safeLocale)
                : formatNumber(refund.amount, safeLocale);
              return (
                <li
                  key={refund.id}
                  className="space-y-2 rounded-md border border-border-default bg-bg-raised p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-number-sm font-semibold text-text-primary tabular-nums">
                      {amount}
                    </span>
                    <Badge tone={tone}>{t(statusKey)}</Badge>
                  </div>
                  {payment && (
                    <p className="break-words font-mono text-number-sm text-text-secondary">
                      {payment.receiptNumber}
                    </p>
                  )}
                  {canManage && STEPS[refund.status].length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {STEPS[refund.status].map((status) => {
                        const [label, text] = STEP_TEXT[status];
                        return (
                          <ConfirmButton
                            key={status}
                            action={action}
                            danger={status === "rejected"}
                            label={t(label)}
                            title={t("m18.refund.decide", { amount })}
                            description={t(text)}
                            onConfirm={() =>
                              action.run(
                                () => decide.mutateAsync({ id: refund.id, input: { status } }),
                                "m18.refund.saved",
                              )
                            }
                          />
                        );
                      })}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <ActionResult action={action} />
      </div>
    </Card>
  );
}
