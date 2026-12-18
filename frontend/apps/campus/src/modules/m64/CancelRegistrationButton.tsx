import type { EventRegistration } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelRegistration } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m64ErrorKey, useM64Permission } from "./actionError";

/** Online-only cancel registration action with confirmation (refund note for wallet payments). */
export function CancelRegistrationButton({
  registration,
  onNotice,
}: {
  readonly registration: EventRegistration;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const canRegister = useM64Permission("m64.registration.create");
  const cancelReg = useCancelRegistration();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const cancellable = registration.status === "registered" || registration.status === "waitlisted";
  if ((!canManage && !canRegister) || !cancellable) return null;

  async function confirmCancel() {
    if (!online) return setError("m64.action.offline");
    setError(null);
    try {
      await cancelReg.mutateAsync({ registrationId: registration.id });
      setOpen(false);
      onNotice("m64.registration.cancelled");
    } catch (err) {
      setError(m64ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), !next && setError(null))}
      trigger={
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || cancelReg.isPending}
        >
          {t("m64.registration.cancel.open")}
        </Button>
      }
      title={t("m64.registration.cancel.title")}
      description={t(
        registration.payment === "wallet"
          ? "m64.registration.cancel.walletNote"
          : "m64.registration.cancel.confirm",
      )}
    >
      {open && (
        <div className="space-y-4">
          {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={cancelReg.isPending}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || cancelReg.isPending}
              onClick={() => void confirmCancel()}
            >
              {cancelReg.isPending ? t("m64.action.saving") : t("m64.registration.cancel.submit")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
