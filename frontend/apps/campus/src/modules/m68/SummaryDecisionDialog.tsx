import { LogbookSummaryDecisionInputSchema, type LogbookSummary } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideLogbookSummary } from "@nexus/services";
import { Badge, Button, Modal, Textarea } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m68ErrorKey, serverFieldPaths, useM68Permission } from "./actionError";
import { FormStatus } from "./InternshipStatusActions";

function SummaryDecisionForm({
  summary,
  onClose,
  onNotice,
}: {
  readonly summary: LogbookSummary;
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideLogbookSummary();
  const [editedText, setEditedText] = useState("");
  const [summaryError, setSummaryError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function decideAs(decision: "accepted" | "edited" | "rejected") {
    if (!online) return setSubmitError("m68.action.offline");
    const trimmed = editedText.trim();
    if (decision === "edited" && (!trimmed || trimmed.length > 2000)) {
      setSummaryError("m68.summary.error.summary");
      return setSubmitError(null);
    }
    const payload = decision === "edited" ? { decision, summary: trimmed } : { decision };
    const parsed = LogbookSummaryDecisionInputSchema.safeParse(payload);
    if (!parsed.success) {
      if (decision === "edited") setSummaryError("m68.summary.error.summary");
      else setSubmitError("m68.action.invalid");
      return;
    }

    setSummaryError(null);
    setSubmitError(null);
    try {
      await decide.mutateAsync({ summaryId: summary.id, input: parsed.data });
      onClose();
      onNotice("m68.summary.decided");
    } catch (err) {
      if (serverFieldPaths(err).has("summary")) {
        setSummaryError("m68.summary.error.summary");
      } else {
        setSubmitError(m68ErrorKey(err));
      }
    }
  }

  const disabled = !online || decide.isPending;

  return (
    <div className="space-y-3">
      <div>
        <Badge tone="brand">{t("m68.summary.aiLabel")}</Badge>
      </div>
      <p className="rounded-md border border-border-default p-3 text-body-sm text-text-primary">
        {summary.summary}
      </p>
      <Textarea
        label={t("m68.summary.field.editedSummary")}
        value={editedText}
        error={summaryError ? t(summaryError) : undefined}
        onChange={(e) => {
          setEditedText(e.target.value);
          setSummaryError(null);
          setSubmitError(null);
        }}
      />
      <FormStatus online={online} error={submitError} />
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:flex-wrap sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          disabled={decide.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          variant="danger"
          className="min-h-11"
          disabled={disabled}
          onClick={() => void decideAs("rejected")}
        >
          {t("m68.summary.reject")}
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          disabled={disabled}
          onClick={() => void decideAs("edited")}
        >
          {t("m68.summary.editAndAccept")}
        </Button>
        <Button
          type="button"
          variant="primary"
          className="min-h-11"
          disabled={disabled}
          onClick={() => void decideAs("accepted")}
        >
          {t("m68.summary.accept")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Online-only human decision dialog for a pending AI logbook summary (`m68.logbook.approve`).
 * Nothing is preselected or accepted on close (D192 rule 7, A-3..A-5).
 * Never echoes summary text or learner names/ids in notices, titles or logs (V-7).
 */
export function SummaryDecisionDialog({
  summary,
  onNotice,
}: {
  readonly summary: LogbookSummary;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canApprove = useM68Permission("m68.logbook.approve");
  const [open, setOpen] = useState(false);

  if (!canApprove || summary.decision !== "pending") return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
          {t("m68.summary.review")}
        </Button>
      }
      title={t("m68.summary.reviewTitle")}
      description={t("m68.summary.reviewDescription")}
    >
      {open && (
        <SummaryDecisionForm summary={summary} onClose={() => setOpen(false)} onNotice={onNotice} />
      )}
    </Modal>
  );
}
