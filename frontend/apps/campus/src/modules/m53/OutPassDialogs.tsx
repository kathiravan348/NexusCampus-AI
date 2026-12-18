import { OutPassDecisionInputSchema, type OutPass } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideOutPass, useGuardianApproveOutPass, useMe } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m53ErrorKey, useM53Permission } from "./actionError";
import { RequestOutPassForm } from "./OutPassRequestForm";

/** Online-only request out-pass dialog (`m53.outpass.request`). */
export function RequestOutPassDialog({
  onNotice,
}: {
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canRequest = useM53Permission("m53.outpass.request");
  const [open, setOpen] = useState(false);

  if (!canRequest) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m53.outPass.request")}
        </Button>
      }
      title={t("m53.outPass.requestTitle")}
    >
      {open && <RequestOutPassForm onClose={() => setOpen(false)} onSuccess={onNotice} />}
    </Modal>
  );
}

/** Online-only guardian approval and staff approve/reject controls on a requested out-pass. */
export function OutPassActions({
  pass,
  onNotice,
}: {
  readonly pass: OutPass;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const me = useMe();
  const canRequest = useM53Permission("m53.outpass.request");
  const canApprove = useM53Permission("m53.outpass.approve");
  const guardianApprove = useGuardianApproveOutPass();
  const decidePass = useDecideOutPass();
  const [confirm, setConfirm] = useState<"guardian" | "approved" | "rejected" | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  if (pass.status !== "requested") return null;

  const isGuardian =
    me.data?.roleProfiles.some((r) => r.kind === "guardian" && r.status === "active") ?? false;
  const showGuardian = canRequest && isGuardian && pass.guardianApprovedAt === null;
  if (!showGuardian && !canApprove) return null;

  const pending = guardianApprove.isPending || decidePass.isPending;

  async function handleConfirm() {
    if (!online) return setError("m53.action.offline");
    setError(null);
    try {
      if (confirm === "guardian") {
        await guardianApprove.mutateAsync({ passId: pass.id });
        setConfirm(null);
        onNotice("m53.outPass.guardianApprovedNotice");
        return;
      }
      if (confirm === "approved" || confirm === "rejected") {
        const parsed = OutPassDecisionInputSchema.safeParse({ decision: confirm });
        if (!parsed.success) return setError("m53.action.invalid");
        await decidePass.mutateAsync({ passId: pass.id, input: parsed.data });
        setConfirm(null);
        onNotice(
          confirm === "approved" ? "m53.outPass.approvedNotice" : "m53.outPass.rejectedNotice",
        );
      }
    } catch (err) {
      setError(
        m53ErrorKey(err, {
          conflictKey:
            confirm === "guardian" ? "m53.action.conflict" : "m53.outPass.decideConflict",
        }),
      );
    }
  }

  const titleKey: MessageKey =
    confirm === "guardian"
      ? "m53.outPass.guardianApproveTitle"
      : confirm === "rejected"
        ? "m53.outPass.rejectTitle"
        : "m53.outPass.approveTitle";
  const descKey: MessageKey =
    confirm === "guardian"
      ? "m53.outPass.guardianApproveDescription"
      : confirm === "rejected"
        ? "m53.outPass.rejectDescription"
        : "m53.outPass.approveDescription";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {showGuardian && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online}
          onClick={() => (setError(null), setConfirm("guardian"))}
        >
          {t("m53.outPass.guardianApprove")}
        </Button>
      )}
      {canApprove && (
        <>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={!online}
            onClick={() => (setError(null), setConfirm("approved"))}
          >
            {t("m53.outPass.approve")}
          </Button>
          <Button
            type="button"
            variant="danger"
            size="sm"
            className="min-h-11"
            disabled={!online}
            onClick={() => (setError(null), setConfirm("rejected"))}
          >
            {t("m53.outPass.reject")}
          </Button>
        </>
      )}
      <Modal
        open={confirm !== null}
        onOpenChange={(next) => {
          if (!next) {
            setConfirm(null);
            setError(null);
          }
        }}
        title={t(titleKey)}
        description={t(descKey)}
      >
        <div className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={pending}
              onClick={() => setConfirm(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant={confirm === "rejected" ? "danger" : "primary"}
              className="min-h-11"
              disabled={!online || pending}
              onClick={() => void handleConfirm()}
            >
              {pending
                ? t("m53.action.saving")
                : t(
                    confirm === "guardian"
                      ? "m53.outPass.guardianApprove"
                      : confirm === "rejected"
                        ? "m53.outPass.reject"
                        : "m53.outPass.approve",
                  )}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
