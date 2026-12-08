import type { PayRun } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useApprovePayRun,
  useCalculatePayRun,
  useCancelPayRun,
  usePayPayRun,
  usePayslips,
  usePublishPayslips,
} from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m48ErrorKey, useM48Permission } from "./actionError";

interface ConfirmModalProps {
  readonly triggerKey: MessageKey;
  readonly triggerVariant: "primary" | "secondary";
  readonly titleKey: MessageKey;
  readonly descriptionKey: MessageKey;
  readonly keepKey: MessageKey;
  readonly submitKey: MessageKey;
  readonly submitVariant: "primary" | "danger";
  readonly noticeKey: MessageKey;
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly online: boolean;
  readonly onRun: () => Promise<unknown>;
  readonly onNotice: (key: MessageKey) => void;
  readonly onClearInline: () => void;
}

function ConfirmPayRunModal(props: ConfirmModalProps) {
  const t = useText();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function handleConfirm() {
    if (!props.online) {
      setError("m48.action.offline");
      return;
    }
    setError(null);
    props.onClearInline();
    try {
      await props.onRun();
      setOpen(false);
      props.onNotice(props.noticeKey);
    } catch (err) {
      setError(m48ErrorKey(err, "m48.runAction.conflict"));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setError(null);
      }}
      trigger={
        <Button variant={props.triggerVariant} className="min-h-11" disabled={props.disabled}>
          {t(props.triggerKey)}
        </Button>
      }
      title={t(props.titleKey)}
      description={t(props.descriptionKey)}
    >
      <div className="space-y-4">
        {!props.online && (
          <p className="text-body-sm text-text-secondary">{t("m48.action.offline")}</p>
        )}
        {error && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(error)}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={props.pending}
            onClick={() => setOpen(false)}
          >
            {t(props.keepKey)}
          </Button>
          <Button
            variant={props.submitVariant}
            className="min-h-11"
            disabled={!props.online || props.pending}
            onClick={() => void handleConfirm()}
          >
            {props.pending ? t("m48.action.saving") : t(props.submitKey)}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function PayRunActionControls({
  payRunId,
  status,
  onNotice,
}: {
  readonly payRunId: string;
  readonly status: PayRun["status"];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const payslips = usePayslips(payRunId);
  const calculate = useCalculatePayRun();
  const approve = useApprovePayRun();
  const pay = usePayPayRun();
  const cancel = useCancelPayRun();
  const publish = usePublishPayslips();
  const [inlineError, setInlineError] = useState<MessageKey | null>(null);

  const hasUnpublished = payslips.data?.items.some((slip) => slip.publishedAt === null) ?? false;
  const showCalculate = status === "draft" || status === "calculated";
  const showApprove = status === "calculated";
  const showCancel = status === "draft" || status === "calculated";
  const showPay = status === "approved";
  const showPublish = status === "approved" || (status === "paid" && hasUnpublished);

  if (!showCalculate && !showApprove && !showCancel && !showPay && !showPublish) return null;

  const busy =
    calculate.isPending ||
    approve.isPending ||
    pay.isPending ||
    cancel.isPending ||
    publish.isPending;

  async function runDirect(
    action: () => Promise<unknown>,
    successKey: MessageKey,
    conflictKey: MessageKey,
  ) {
    if (!online) {
      setInlineError("m48.action.offline");
      return;
    }
    setInlineError(null);
    try {
      await action();
      onNotice(successKey);
    } catch (err) {
      setInlineError(m48ErrorKey(err, conflictKey));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {showCalculate && (
          <Button
            variant={status === "draft" ? "primary" : "secondary"}
            className="min-h-11"
            disabled={!online || busy}
            onClick={() =>
              void runDirect(
                () => calculate.mutateAsync({ payRunId }),
                status === "draft" ? "m48.runAction.calculated" : "m48.runAction.recalculated",
                "m48.runAction.conflict",
              )
            }
          >
            {calculate.isPending
              ? t("m48.action.saving")
              : t(status === "draft" ? "m48.runAction.calculate" : "m48.runAction.recalculate")}
          </Button>
        )}

        {showApprove && (
          <Button
            variant="primary"
            className="min-h-11"
            disabled={!online || busy}
            onClick={() =>
              void runDirect(
                () => approve.mutateAsync({ payRunId }),
                "m48.runAction.approved",
                "m48.runAction.approveCriticalFlags",
              )
            }
          >
            {approve.isPending ? t("m48.action.saving") : t("m48.runAction.approve")}
          </Button>
        )}

        {showPublish && (
          <Button
            variant={status === "paid" ? "primary" : "secondary"}
            className="min-h-11"
            disabled={!online || busy}
            onClick={() =>
              void runDirect(
                () => publish.mutateAsync({ payRunId }),
                "m48.runAction.published",
                "m48.runAction.conflict",
              )
            }
          >
            {publish.isPending ? t("m48.action.saving") : t("m48.runAction.publishPayslips")}
          </Button>
        )}

        {showPay && (
          <ConfirmPayRunModal
            triggerKey="m48.runAction.markPaid"
            triggerVariant="primary"
            titleKey="m48.runAction.markPaidTitle"
            descriptionKey="m48.runAction.markPaidConfirm"
            keepKey="common.cancel"
            submitKey="m48.runAction.markPaidSubmit"
            submitVariant="primary"
            noticeKey="m48.runAction.paid"
            disabled={!online || busy}
            pending={pay.isPending}
            online={online}
            onRun={() => pay.mutateAsync({ payRunId })}
            onNotice={onNotice}
            onClearInline={() => setInlineError(null)}
          />
        )}

        {showCancel && (
          <ConfirmPayRunModal
            triggerKey="m48.runAction.cancel"
            triggerVariant="secondary"
            titleKey="m48.runAction.cancelTitle"
            descriptionKey="m48.runAction.cancelConfirm"
            keepKey="m48.runAction.cancelKeep"
            submitKey="m48.runAction.cancelSubmit"
            submitVariant="danger"
            noticeKey="m48.runAction.cancelled"
            disabled={!online || busy}
            pending={cancel.isPending}
            online={online}
            onRun={() => cancel.mutateAsync({ payRunId })}
            onNotice={onNotice}
            onClearInline={() => setInlineError(null)}
          />
        )}
      </div>

      {!online && <p className="text-body-sm text-text-secondary">{t("m48.action.offline")}</p>}
      {inlineError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(inlineError)}
        </p>
      )}
    </div>
  );
}

export interface PayRunActionsProps {
  readonly payRunId: string;
  readonly status: PayRun["status"];
  readonly onNotice: (key: MessageKey) => void;
}

/** Online-only pay run state actions for holders of `m48.payroll.run`. */
export function PayRunActions({ payRunId, status, onNotice }: PayRunActionsProps) {
  const canRun = useM48Permission("m48.payroll.run");
  if (!canRun || status === "cancelled") return null;
  return <PayRunActionControls payRunId={payRunId} status={status} onNotice={onNotice} />;
}
