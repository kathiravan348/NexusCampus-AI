import { BedAllocationEndInputSchema, type BedAllocation } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useEndAllocation } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m53ErrorKey, serverFieldPaths, useM53Permission } from "./actionError";

/** Online-only end bed allocation confirmation dialog (`m53.hostel.manage`, active allocations only). */
export function EndAllocationDialog({
  allocation,
  onNotice,
}: {
  readonly allocation: BedAllocation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const endAllocation = useEndAllocation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (!canManage || allocation.status !== "active") return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m53.action.offline");
    const trimmed = reason.trim();
    if (trimmed.length === 0)
      return (setReasonError("m53.allocation.endReasonRequired"), setSubmitError(null));
    const parsed = BedAllocationEndInputSchema.safeParse({ endedReason: trimmed });
    if (!parsed.success) return setSubmitError("m53.action.invalid");
    setReasonError(null);
    setSubmitError(null);
    try {
      await endAllocation.mutateAsync({ allocationId: allocation.id, input: parsed.data });
      setOpen(false);
      setReason("");
      onNotice("m53.allocation.ended");
    } catch (err) {
      const paths = serverFieldPaths(err);
      if (paths.has("endedReason")) {
        setReasonError("m53.allocation.endReasonRequired");
        return;
      }
      setSubmitError(m53ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setReasonError(null), setSubmitError(null))}
      trigger={
        <Button type="button" variant="danger" size="sm" className="min-h-11" disabled={!online}>
          {t("m53.allocation.end")}
        </Button>
      }
      title={t("m53.allocation.endTitle")}
      description={t("m53.allocation.endDescription")}
    >
      {open && (
        <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <Input
            label={t("m53.allocation.endReason")}
            value={reason}
            required
            className="min-h-11"
            onChange={(e) => setReason(e.target.value)}
            {...(reasonError ? { error: t(reasonError) } : {})}
          />
          {submitError && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(submitError)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={endAllocation.isPending}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="danger"
              className="min-h-11"
              disabled={!online || endAllocation.isPending}
            >
              {endAllocation.isPending ? t("m53.action.saving") : t("m53.allocation.endConfirm")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
