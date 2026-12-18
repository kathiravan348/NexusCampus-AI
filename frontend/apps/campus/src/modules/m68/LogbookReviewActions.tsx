import { LogbookReturnInputSchema, type LogbookEntry } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useApproveLogbookWeek, useReturnLogbookWeek } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m68ErrorKey, serverFieldPaths, useM68Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./InternshipStatusActions";

function ReturnWeekForm({
  entryId,
  onClose,
  onNotice,
}: {
  readonly entryId: string;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const returnWeek = useReturnLogbookWeek();
  const [comment, setComment] = useState("");
  const [commentError, setCommentError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m68.action.offline");
    const trimmed = comment.trim();
    if (!trimmed || trimmed.length > 500) {
      setCommentError("m68.logbook.error.supervisorComment");
      return setSubmitError(null);
    }
    const parsed = LogbookReturnInputSchema.safeParse({ supervisorComment: trimmed });
    if (!parsed.success) {
      setCommentError("m68.logbook.error.supervisorComment");
      return setSubmitError(null);
    }
    setCommentError(null);
    setSubmitError(null);
    try {
      await returnWeek.mutateAsync({ entryId, input: parsed.data });
      onClose();
      onNotice("m68.logbook.returned");
    } catch (err) {
      if (serverFieldPaths(err).has("supervisorComment")) {
        setCommentError("m68.logbook.error.supervisorComment");
      } else {
        setSubmitError(m68ErrorKey(err));
      }
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Textarea
        label={t("m68.logbook.returnCommentLabel")}
        value={comment}
        required
        error={commentError ? t(commentError) : undefined}
        onChange={(e) => {
          setComment(e.target.value);
          setCommentError(null);
          setSubmitError(null);
        }}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={returnWeek.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={returnWeek.isPending ? t("m68.action.saving") : t("m68.logbook.returnConfirm")}
        onCancel={onClose}
      />
    </form>
  );
}

/**
 * Online-only approve / return controls on a submitted logbook week (`m68.logbook.approve`).
 * Never echoes logbook text or supervisor comment in notices or logs (V-7).
 */
export function LogbookReviewActions({
  entry,
  onNotice,
}: {
  readonly entry: LogbookEntry;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canApprove = useM68Permission("m68.logbook.approve");
  const approveWeek = useApproveLogbookWeek();
  const [returnOpen, setReturnOpen] = useState(false);
  const [actionError, setActionError] = useState<MessageKey | null>(null);

  if (!canApprove || entry.status !== "submitted") return null;

  async function handleApprove() {
    if (!online) return setActionError("m68.action.offline");
    setActionError(null);
    try {
      await approveWeek.mutateAsync({ entryId: entry.id });
      onNotice("m68.logbook.approved");
    } catch (err) {
      setActionError(m68ErrorKey(err));
    }
  }

  return (
    <>
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="min-h-11"
        disabled={!online || approveWeek.isPending}
        onClick={() => void handleApprove()}
      >
        {t("m68.logbook.approve")}
      </Button>
      <Modal
        open={returnOpen}
        onOpenChange={setReturnOpen}
        trigger={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online || approveWeek.isPending}
          >
            {t("m68.logbook.return")}
          </Button>
        }
        title={t("m68.logbook.returnTitle")}
        description={t("m68.logbook.returnDescription")}
      >
        {returnOpen && (
          <ReturnWeekForm
            entryId={entry.id}
            onClose={() => setReturnOpen(false)}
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
