import { LeaveDecisionInputSchema, type StaffLeaveRequest } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCancelLeave, useDecideLeave } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m49ErrorKey, useM49Permission } from "./actionError";

const NOTE_MAX = 500;

function RejectLeaveForm({
  requestId,
  onClose,
  onSuccess,
}: {
  readonly requestId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideLeave();
  const [note, setNote] = useState("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m49.action.offline");
      return;
    }
    const trimmed = note.trim();
    if (trimmed.length === 0) {
      setFieldError("m49.reject.noteRequired");
      setSubmitError(null);
      return;
    }
    if (trimmed.length > NOTE_MAX) {
      setFieldError("m49.reject.noteTooLong");
      setSubmitError(null);
      return;
    }
    const parsed = LeaveDecisionInputSchema.safeParse({ decision: "rejected", note: trimmed });
    if (!parsed.success) {
      setSubmitError("m49.action.invalid");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await decide.mutateAsync({ leaveRequestId: requestId, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m49ErrorKey(err, "m49.leave.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Textarea
        label={t("m49.reject.note")}
        description={t("m49.reject.noteHint")}
        value={note}
        required
        maxLength={NOTE_MAX}
        onChange={(event) => {
          setNote(event.target.value);
          setFieldError(null);
          setSubmitError(null);
        }}
        {...(fieldError ? { error: t(fieldError) } : {})}
      />
      {!online && <p className="text-body-sm text-text-secondary">{t("m49.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={decide.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="danger"
          className="min-h-11"
          disabled={!online || decide.isPending}
        >
          {decide.isPending ? t("m49.action.saving") : t("m49.reject.submit")}
        </Button>
      </div>
    </form>
  );
}

export interface LeaveRequestActionsProps {
  readonly requestId: string;
  readonly requestStaffProfileId: string;
  readonly status: StaffLeaveRequest["status"];
  readonly ownStaffProfileId: string | null;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only actions inside the leave request detail panel:
 * - "Cancel request" with confirmation for the requester's own `pending` requests (`m49.leave.request`).
 * - "Approve" / "Reject" (required note) for `pending` requests of other staff (`m49.leave.approve`).
 */
export function LeaveRequestActions({
  requestId,
  requestStaffProfileId,
  status,
  ownStaffProfileId,
  onNotice,
}: LeaveRequestActionsProps) {
  const t = useText();
  const online = useOnline();
  const canRequest = useM49Permission("m49.leave.request");
  const canApprove = useM49Permission("m49.leave.approve");
  const cancel = useCancelLeave();
  const decide = useDecideLeave();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [cancelError, setCancelError] = useState<MessageKey | null>(null);
  const [approveError, setApproveError] = useState<MessageKey | null>(null);

  if (status !== "pending" || ownStaffProfileId === null) return null;

  const isOwn = requestStaffProfileId === ownStaffProfileId;
  const showCancel = canRequest && isOwn;
  const showDecide = canApprove && !isOwn;
  if (!showCancel && !showDecide) return null;

  async function handleCancel() {
    if (!online) {
      setCancelError("m49.action.offline");
      return;
    }
    setCancelError(null);
    try {
      await cancel.mutateAsync({ leaveRequestId: requestId });
      setCancelOpen(false);
      onNotice("m49.cancel.done");
    } catch (err) {
      setCancelError(m49ErrorKey(err, "m49.leave.conflict"));
    }
  }

  async function handleApprove() {
    if (!online) {
      setApproveError("m49.action.offline");
      return;
    }
    setApproveError(null);
    try {
      await decide.mutateAsync({
        leaveRequestId: requestId,
        input: { decision: "approved", note: null },
      });
      onNotice("m49.decide.approved");
    } catch (err) {
      setApproveError(m49ErrorKey(err, "m49.leave.conflict"));
    }
  }

  const busy = cancel.isPending || decide.isPending;

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        {showCancel && (
          <Modal
            open={cancelOpen}
            onOpenChange={(next) => {
              setCancelOpen(next);
              if (!next) setCancelError(null);
            }}
            trigger={
              <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
                {t("m49.cancel.open")}
              </Button>
            }
            title={t("m49.cancel.title")}
            description={t("m49.cancel.confirm")}
          >
            <div className="space-y-4">
              {!online && (
                <p className="text-body-sm text-text-secondary">{t("m49.action.offline")}</p>
              )}
              {cancelError && (
                <p role="alert" className="text-body-sm text-danger-text">
                  {t(cancelError)}
                </p>
              )}
              <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                <Button
                  variant="secondary"
                  className="min-h-11"
                  disabled={cancel.isPending}
                  onClick={() => setCancelOpen(false)}
                >
                  {t("m49.cancel.keep")}
                </Button>
                <Button
                  variant="danger"
                  className="min-h-11"
                  disabled={!online || cancel.isPending}
                  onClick={() => void handleCancel()}
                >
                  {cancel.isPending ? t("m49.action.saving") : t("m49.cancel.submit")}
                </Button>
              </div>
            </div>
          </Modal>
        )}

        {showDecide && (
          <>
            <Button
              variant="primary"
              className="min-h-11"
              disabled={!online || busy}
              onClick={() => void handleApprove()}
            >
              {decide.isPending ? t("m49.action.saving") : t("m49.decide.approve")}
            </Button>
            <Modal
              open={rejectOpen}
              onOpenChange={setRejectOpen}
              trigger={
                <Button variant="secondary" className="min-h-11" disabled={!online || busy}>
                  {t("m49.decide.reject")}
                </Button>
              }
              title={t("m49.reject.title")}
              description={t("m49.reject.description")}
            >
              {rejectOpen && (
                <RejectLeaveForm
                  requestId={requestId}
                  onClose={() => setRejectOpen(false)}
                  onSuccess={() => onNotice("m49.decide.rejected")}
                />
              )}
            </Modal>
          </>
        )}
      </div>

      {!online && <p className="text-body-sm text-text-secondary">{t("m49.action.offline")}</p>}
      {approveError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(approveError)}
        </p>
      )}
    </div>
  );
}
