import type { PositionStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useSetPositionStatus } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m47ErrorKey, useM47Permission } from "./actionError";

export interface PositionActionsProps {
  readonly positionId: string;
  readonly status: PositionStatus;
  readonly describedBy?: string;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only controls to freeze (open), reopen (frozen) or permanently close (open / frozen) an
 * approved position. Hidden when closed or without `m47.staff.manage` (D163).
 */
export function PositionActions({
  positionId,
  status,
  describedBy,
  onNotice,
}: PositionActionsProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.staff.manage");
  const setStatus = useSetPositionStatus();
  const [closeOpen, setCloseOpen] = useState(false);
  const [actionError, setActionError] = useState<MessageKey | null>(null);
  const [closeError, setCloseError] = useState<MessageKey | null>(null);

  if (!canManage || status === "closed") return null;

  const isOpen = status === "open";
  const pending = setStatus.isPending;

  async function handleToggle(target: "frozen" | "open") {
    if (!online) {
      setActionError("m47.action.offline");
      return;
    }
    setActionError(null);
    try {
      await setStatus.mutateAsync({ positionId, input: { status: target } });
      onNotice(target === "frozen" ? "m47.position.frozen" : "m47.position.reopened");
    } catch (err) {
      setActionError(m47ErrorKey(err, "m47.position.conflict"));
    }
  }

  async function handleClose() {
    if (!online) {
      setCloseError("m47.action.offline");
      return;
    }
    setCloseError(null);
    try {
      await setStatus.mutateAsync({ positionId, input: { status: "closed" } });
      setCloseOpen(false);
      onNotice("m47.position.closed");
    } catch (err) {
      setCloseError(m47ErrorKey(err, "m47.position.conflict"));
    }
  }

  return (
    <div className="space-y-1 shrink-0">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={isOpen ? "secondary" : "primary"}
          className="min-h-11 shrink-0"
          disabled={!online || pending}
          {...(describedBy ? { "aria-describedby": describedBy } : {})}
          onClick={() => void handleToggle(isOpen ? "frozen" : "open")}
        >
          {pending
            ? t("m47.action.saving")
            : t(isOpen ? "m47.position.freeze" : "m47.position.reopen")}
        </Button>

        <Modal
          open={closeOpen}
          onOpenChange={(next) => {
            setCloseOpen(next);
            if (!next) setCloseError(null);
          }}
          trigger={
            <Button
              variant="secondary"
              className="min-h-11 shrink-0"
              disabled={!online || pending}
              {...(describedBy ? { "aria-describedby": describedBy } : {})}
            >
              {t("m47.position.close")}
            </Button>
          }
          title={t("m47.position.closeTitle")}
          description={t("m47.position.closeConfirm")}
        >
          <div className="space-y-4">
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>
            )}
            {closeError && (
              <p role="alert" className="text-body-sm text-danger-text">
                {t(closeError)}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={pending}
                onClick={() => setCloseOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                variant="danger"
                className="min-h-11"
                disabled={!online || pending}
                onClick={() => void handleClose()}
              >
                {pending ? t("m47.action.saving") : t("m47.position.closeSubmit")}
              </Button>
            </div>
          </div>
        </Modal>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
      {actionError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(actionError)}
        </p>
      )}
    </div>
  );
}
