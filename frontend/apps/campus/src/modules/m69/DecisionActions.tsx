import {
  CreditTransferDecisionInputSchema,
  MobilityChecklistDecisionInputSchema,
  type CreditTransfer,
  type MobilityChecklist,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideCreditTransfer, useDecideMobilityChecklist, useSubjects } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m69ErrorKey, useM69Permission } from "./actionError";
import { DialogFooter } from "./ProfileDialogs";

/**
 * Online-only credit transfer decision controls (`m69.transfer.decide` only, deny by default).
 * A person must click Approve or Reject; never echoes names, institutions, courses or reasons (V-7).
 */
export function TransferDecisionActions({
  transfer,
  onNotice,
}: {
  readonly transfer: CreditTransfer;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canDecide = useM69Permission("m69.transfer.decide");
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  if (!canDecide || transfer.status !== "requested") return null;

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Modal
          open={approveOpen}
          onOpenChange={setApproveOpen}
          trigger={
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="min-h-11"
              disabled={!online}
            >
              {t("m69.transfer.approve")}
            </Button>
          }
          title={t("m69.transfer.approveTitle")}
        >
          {approveOpen && (
            <ApproveTransferForm
              transfer={transfer}
              onClose={() => setApproveOpen(false)}
              onSaved={() => (setApproveOpen(false), onNotice("m69.transfer.approvedNotice"))}
            />
          )}
        </Modal>
        <Modal
          open={rejectOpen}
          onOpenChange={setRejectOpen}
          trigger={
            <Button
              type="button"
              variant="danger"
              size="sm"
              className="min-h-11"
              disabled={!online}
            >
              {t("m69.transfer.reject")}
            </Button>
          }
          title={t("m69.transfer.rejectTitle")}
        >
          {rejectOpen && (
            <RejectTransferForm
              transfer={transfer}
              onClose={() => setRejectOpen(false)}
              onSaved={() => (setRejectOpen(false), onNotice("m69.transfer.rejectedNotice"))}
            />
          )}
        </Modal>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
    </div>
  );
}

function ApproveTransferForm({
  transfer,
  onClose,
  onSaved,
}: {
  readonly transfer: CreditTransfer;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const subjects = useSubjects();
  const decide = useDecideCreditTransfer();
  const [credits, setCredits] = useState(String(transfer.externalCredits));
  const [mappedCourseId, setMappedCourseId] = useState(transfer.mappedCourseId ?? "");
  const [creditsErr, setCreditsErr] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  const courseOptions = [
    { value: "", label: t("m69.profile.form.noneOption") },
    ...(subjects.data?.items ?? []).map((s) => ({ value: s.id, label: s.name })),
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const num = Number(credits.trim() === "" ? "NaN" : credits);
    if (!Number.isFinite(num) || num < 0 || num > 60 || Math.round(num * 2) !== num * 2) {
      return (setCreditsErr("m69.transfer.form.grantedCreditsInvalid"), setError(null));
    }
    const parsed = CreditTransferDecisionInputSchema.safeParse({
      decision: "approved",
      grantedCredits: num,
      mappedCourseId: mappedCourseId || null,
    });
    if (!parsed.success) return setError("m69.action.invalid");
    setCreditsErr(null);
    setError(null);
    try {
      await decide.mutateAsync({ transferId: transfer.id, input: parsed.data });
      onSaved();
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      <Input
        type="number"
        step={0.5}
        min={0}
        max={60}
        label={t("m69.transfer.form.grantedCredits")}
        value={credits}
        error={creditsErr ? t(creditsErr) : undefined}
        onChange={(e) => setCredits(e.target.value)}
      />
      <Select
        label={t("m69.transfer.form.mappedCourse")}
        options={courseOptions}
        value={mappedCourseId}
        onChange={(e) => setMappedCourseId(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <DialogFooter
        online={online}
        pending={decide.isPending}
        submitKey="m69.transfer.confirmApprove"
        variant="primary"
        onClose={onClose}
      />
    </form>
  );
}

function RejectTransferForm({
  transfer,
  onClose,
  onSaved,
}: {
  readonly transfer: CreditTransfer;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideCreditTransfer();
  const [reason, setReason] = useState("");
  const [reasonErr, setReasonErr] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m69.action.offline");
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > 300) {
      return (setReasonErr("m69.transfer.form.reasonRequired"), setError(null));
    }
    const parsed = CreditTransferDecisionInputSchema.safeParse({
      decision: "rejected",
      mappedCourseId: transfer.mappedCourseId,
      reason: trimmed,
    });
    if (!parsed.success) return setError("m69.action.invalid");
    setReasonErr(null);
    setError(null);
    try {
      await decide.mutateAsync({ transferId: transfer.id, input: parsed.data });
      onSaved();
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-3">
      <Textarea
        label={t("m69.transfer.form.reason")}
        value={reason}
        error={reasonErr ? t(reasonErr) : undefined}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <DialogFooter
        online={online}
        pending={decide.isPending}
        submitKey="m69.transfer.confirmReject"
        variant="danger"
        onClose={onClose}
      />
    </form>
  );
}

/**
 * Online-only human decision controls for a pending AI mobility checklist (`m69.international.manage`, D192 rule 7).
 * Items are never modified; nothing is decided without a person's click.
 */
export function ChecklistDecisionActions({
  checklist,
  onNotice,
}: {
  readonly checklist: MobilityChecklist;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const decide = useDecideMobilityChecklist();
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage || checklist.decision !== "pending") return null;

  async function apply(decision: "accepted" | "dismissed") {
    if (!online) return setError("m69.action.offline");
    const parsed = MobilityChecklistDecisionInputSchema.safeParse({ decision });
    if (!parsed.success) return setError("m69.action.invalid");
    setError(null);
    try {
      await decide.mutateAsync({ checklistId: checklist.id, input: parsed.data });
      onNotice(
        decision === "accepted" ? "m69.checklist.acceptedNotice" : "m69.checklist.dismissedNotice",
      );
    } catch (err) {
      setError(m69ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <p className="text-body-sm text-text-secondary">{t("m69.checklist.humanDecisionNote")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void apply("accepted")}
        >
          {t("m69.checklist.accept")}
        </Button>
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void apply("dismissed")}
        >
          {t("m69.checklist.dismiss")}
        </Button>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
