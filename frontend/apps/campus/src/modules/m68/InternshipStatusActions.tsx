import { InternshipPatchSchema, type Internship } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useUpdateInternship } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m68ErrorKey, serverFieldPaths, useM68Permission } from "./actionError";

export function FormStatus({
  online,
  error,
}: {
  readonly online: boolean;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  return (
    <>
      {!online && <p className="text-body-sm text-text-secondary">{t("m68.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </>
  );
}

export function DialogFooter({
  busy,
  disabled = false,
  cancelLabel,
  submitLabel,
  submitVariant = "primary",
  onCancel,
  onSubmitClick,
}: {
  readonly busy: boolean;
  readonly disabled?: boolean;
  readonly cancelLabel: string;
  readonly submitLabel: string;
  readonly submitVariant?: "primary" | "danger";
  readonly onCancel: () => void;
  readonly onSubmitClick?: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={busy}
        onClick={onCancel}
      >
        {cancelLabel}
      </Button>
      <Button
        type={onSubmitClick ? "button" : "submit"}
        variant={submitVariant}
        className="min-h-11"
        disabled={disabled || busy}
        onClick={onSubmitClick}
      >
        {submitLabel}
      </Button>
    </div>
  );
}

function TerminateForm({
  internshipId,
  onClose,
  onNotice,
}: {
  readonly internshipId: string;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const updateInternship = useUpdateInternship();
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m68.action.offline");
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > 300) {
      setReasonError("m68.internship.error.terminatedReason");
      return setSubmitError(null);
    }
    const parsed = InternshipPatchSchema.safeParse({
      status: "terminated",
      terminatedReason: trimmed,
    });
    if (!parsed.success) {
      setReasonError("m68.internship.error.terminatedReason");
      return setSubmitError(null);
    }
    setReasonError(null);
    setSubmitError(null);
    try {
      await updateInternship.mutateAsync({ internshipId, input: parsed.data });
      onClose();
      onNotice("m68.internship.terminated");
    } catch (err) {
      if (serverFieldPaths(err).has("terminatedReason")) {
        setReasonError("m68.internship.error.terminatedReason");
      } else {
        setSubmitError(m68ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Textarea
        label={t("m68.internship.terminateReasonLabel")}
        value={reason}
        required
        error={reasonError ? t(reasonError) : undefined}
        onChange={(e) => {
          setReason(e.target.value);
          setReasonError(null);
          setSubmitError(null);
        }}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={updateInternship.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={
          updateInternship.isPending ? t("m68.action.saving") : t("m68.internship.terminateConfirm")
        }
        submitVariant="danger"
        onCancel={onClose}
      />
    </form>
  );
}

/**
 * Online-only internship state transitions (`m68.internship.manage`):
 * planned -> Start (active), active -> Complete (completed), planned/active -> Terminate (with reason).
 * Completed and terminated internships show no state controls. No delete.
 */
export function InternshipStatusActions({
  internship,
  onNotice,
}: {
  readonly internship: Internship;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM68Permission("m68.internship.manage");
  const updateInternship = useUpdateInternship();
  const [terminateOpen, setTerminateOpen] = useState(false);
  const [actionError, setActionError] = useState<MessageKey | null>(null);

  if (!canManage || (internship.status !== "planned" && internship.status !== "active")) {
    return null;
  }

  async function transition(status: "active" | "completed", successKey: MessageKey) {
    if (!online) return setActionError("m68.action.offline");
    setActionError(null);
    try {
      await updateInternship.mutateAsync({ internshipId: internship.id, input: { status } });
      onNotice(successKey);
    } catch (err) {
      setActionError(m68ErrorKey(err));
    }
  }

  return (
    <>
      {internship.status === "planned" && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || updateInternship.isPending}
          onClick={() => void transition("active", "m68.internship.started")}
        >
          {t("m68.internship.start")}
        </Button>
      )}
      {internship.status === "active" && (
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || updateInternship.isPending}
          onClick={() => void transition("completed", "m68.internship.completed")}
        >
          {t("m68.internship.complete")}
        </Button>
      )}
      <Modal
        open={terminateOpen}
        onOpenChange={setTerminateOpen}
        trigger={
          <Button
            type="button"
            variant="danger"
            size="sm"
            className="min-h-11"
            disabled={!online || updateInternship.isPending}
          >
            {t("m68.internship.terminate")}
          </Button>
        }
        title={t("m68.internship.terminateTitle")}
        description={t("m68.internship.terminateDescription")}
      >
        {terminateOpen && (
          <TerminateForm
            internshipId={internship.id}
            onClose={() => setTerminateOpen(false)}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {actionError && (
        <p role="alert" className="w-full text-body-sm text-danger-text">
          {t(actionError)}
        </p>
      )}
    </>
  );
}
