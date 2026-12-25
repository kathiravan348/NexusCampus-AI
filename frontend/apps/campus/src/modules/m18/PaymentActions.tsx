import { FeeRefundInputSchema, type FeePayment, type FeeReceipt } from "@nexus/contracts";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useFeeReceipt, useRequestFeeRefund } from "@nexus/services";
import { Button, Input, printPaper, Textarea } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { majorToMinor } from "./PaymentsTab";
import { ReceiptPaper } from "./ReceiptPaper";

export interface PaymentActionsProps {
  readonly payment: FeePayment;
  /** The viewer may ask for a refund. */
  readonly canManage: boolean;
}

/** Print the receipt of a received payment, or ask for a refund of it (NEX-807). */
export function PaymentActions({ payment, canManage }: PaymentActionsProps) {
  const t = useText();
  const { locale } = useRuntime();
  const action = useOnlineAction();
  const read = useFeeReceipt();
  const refund = useRequestFeeRefund();
  const owner = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<FeeReceipt | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  if (payment.status !== "succeeded") return null;

  const input = FeeRefundInputSchema.safeParse({
    paymentId: payment.id,
    amount: majorToMinor(amount, payment.currency),
    reason,
  });
  const most = formatMoney(
    payment.amount,
    payment.currency,
    isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
  );

  const print = () =>
    action.run(async () => {
      try {
        const receipt = await read.mutateAsync(payment.id);
        if (!owner.current) return;
        flushSync(() => setCopy(receipt));
        await printPaper(owner.current);
      } finally {
        read.reset();
        setCopy(null);
      }
    }, "m18.receipt.done");

  return (
    <div ref={owner} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="min-h-11"
          disabled={action.disabled}
          aria-label={t("m18.receipt.printNamed", { number: payment.receiptNumber })}
          onClick={() => void print()}
        >
          {t("m18.receipt.print")}
        </Button>
        {canManage && (
          <ConfirmButton
            action={action}
            keepOnFailure
            label={t("m18.refund.ask")}
            title={t("m18.refund.title", { number: payment.receiptNumber })}
            description={t("m18.refund.text")}
            ready={input.success && input.data.amount <= payment.amount}
            onOpen={() => {
              setAmount("");
              setReason("");
            }}
            onConfirm={() =>
              action.run(
                () =>
                  input.success ? refund.mutateAsync(input.data) : Promise.reject(input.error),
                "m18.refund.asked",
              )
            }
          >
            <div className="space-y-4">
              <Input
                numeric
                inputMode="decimal"
                required
                label={t("m18.concession.amount", { currency: payment.currency })}
                description={t("m18.refund.most", { amount: most })}
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
              <Textarea
                required
                maxLength={300}
                label={t("m18.concession.reason")}
                description={t("m18.concession.reasonHint")}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
              <ActionResult action={action} />
            </div>
          </ConfirmButton>
        )}
      </div>
      <ActionResult action={action} />
      {copy && <ReceiptPaper receipt={copy} />}
    </div>
  );
}
