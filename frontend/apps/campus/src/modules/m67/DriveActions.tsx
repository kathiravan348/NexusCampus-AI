import type { PlacementDrive, PlacementDriveStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useUpdateDrive } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { DriveForm } from "./DriveDialogs";
import { m67ErrorKey, useM67Permission } from "./actionError";

type StepTarget = "open" | "closed" | "completed";
const NEXT_STATUS: Readonly<Partial<Record<PlacementDriveStatus, StepTarget>>> = {
  draft: "open",
  open: "closed",
  closed: "completed",
};
const STEP_LABEL: Readonly<Record<StepTarget, MessageKey>> = {
  open: "m67.drive.step.open",
  closed: "m67.drive.step.close",
  completed: "m67.drive.step.complete",
};
const STEP_NOTICE: Readonly<Record<StepTarget, MessageKey>> = {
  open: "m67.drive.openedNotice",
  closed: "m67.drive.closedNotice",
  completed: "m67.drive.completedNotice",
};

/** Per-drive Edit (draft/open) and next status step controls (`m67.placement.manage`). */
export function DriveActions({
  drive,
  onNotice,
}: {
  readonly drive: PlacementDrive;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM67Permission("m67.placement.manage");
  const updateDrive = useUpdateDrive();
  const [editOpen, setEditOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage) return null;

  const canEdit = drive.status === "draft" || drive.status === "open";
  const nextStatus = NEXT_STATUS[drive.status];
  async function advanceStatus(target: StepTarget) {
    if (!online) return setError("m67.action.offline");
    setError(null);
    try {
      await updateDrive.mutateAsync({ driveId: drive.id, input: { status: target } });
      setConfirmClose(false);
      onNotice(STEP_NOTICE[target]);
    } catch (e) {
      setError(m67ErrorKey(e));
    }
  }

  const editTrigger = (
    <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
      {t("m67.action.edit")}
    </Button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canEdit && (
        <Modal
          open={editOpen}
          onOpenChange={setEditOpen}
          trigger={editTrigger}
          title={t("m67.drive.editTitle")}
        >
          {editOpen && (
            <DriveForm drive={drive} onClose={() => setEditOpen(false)} onSuccess={onNotice} />
          )}
        </Modal>
      )}
      {nextStatus && (
        <Button
          type="button"
          variant={nextStatus === "closed" ? "danger" : "primary"}
          size="sm"
          className="min-h-11"
          disabled={!online || updateDrive.isPending}
          onClick={() =>
            nextStatus === "closed"
              ? (setError(null), setConfirmClose(true))
              : void advanceStatus(nextStatus)
          }
        >
          {t(STEP_LABEL[nextStatus])}
        </Button>
      )}
      {error && !confirmClose && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Modal
        open={confirmClose}
        onOpenChange={(n) => (setConfirmClose(n), setError(null))}
        title={t("m67.drive.closeTitle")}
        description={t("m67.drive.closeDescription")}
      >
        <div className="space-y-3">
          {error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(error)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              disabled={updateDrive.isPending}
              onClick={() => setConfirmClose(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!online || updateDrive.isPending}
              onClick={() => void advanceStatus("closed")}
            >
              {updateDrive.isPending ? t("m67.action.saving") : t("m67.drive.step.close")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
