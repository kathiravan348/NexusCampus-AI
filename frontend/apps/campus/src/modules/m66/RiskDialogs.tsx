import {
  RiskAssessmentInputSchema,
  TripAiDraftDecisionInputSchema,
  type RiskAssessment,
  type TripAiDraft,
  type TripHazard,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAddRiskAssessment,
  useApproveRiskAssessment,
  useDecideTripAiDraft,
} from "@nexus/services";
import { Badge, Button, Input, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey, useM66Permission } from "./actionError";

const LEVEL_KEYS: readonly { readonly value: string; readonly key: MessageKey }[] = [
  { value: "1", key: "m66.risk.level.veryLow" },
  { value: "2", key: "m66.risk.level.low" },
  { value: "3", key: "m66.risk.level.medium" },
  { value: "4", key: "m66.risk.level.high" },
  { value: "5", key: "m66.risk.level.veryHigh" },
];
const EMPTY_HAZARD: TripHazard = { hazard: "", likelihood: 2, severity: 3, controls: "" };
const cleanHazards = (rows: readonly TripHazard[]) => {
  const cleaned = rows.map((h) => ({ ...h, hazard: h.hazard.trim(), controls: h.controls.trim() }));
  return cleaned.some((h) => !h.hazard || !h.controls) ? null : cleaned;
};

function Err({ msg }: { readonly msg: MessageKey | null }) {
  const t = useText();
  return msg ? (
    <p role="alert" className="text-body-sm text-danger-text">
      {t(msg)}
    </p>
  ) : null;
}

export function RiskFooter({
  online,
  pending,
  submitKey,
  onClose,
}: {
  readonly online: boolean;
  readonly pending: boolean;
  readonly submitKey: MessageKey;
  readonly onClose: () => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={pending}
        onClick={onClose}
      >
        {t("common.cancel")}
      </Button>
      <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
        {pending ? t("m66.action.saving") : t(submitKey)}
      </Button>
    </div>
  );
}

function HazardsEditor({
  hazards,
  onChange,
  error,
}: {
  readonly hazards: readonly TripHazard[];
  readonly onChange: (next: readonly TripHazard[]) => void;
  readonly error: MessageKey | null;
}) {
  const t = useText();
  const levelOptions = LEVEL_KEYS.map((l) => ({ value: l.value, label: t(l.key) }));
  const update = (index: number, patch: Partial<TripHazard>) =>
    onChange(hazards.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div className="space-y-3">
      {hazards.map((row, index) => (
        <div key={index} className="space-y-2 rounded-md border border-border-default p-2.5">
          <Input
            label={t("m66.risk.form.hazard")}
            value={row.hazard}
            required
            className="min-h-11"
            onChange={(e) => update(index, { hazard: e.target.value })}
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Select
              label={t("m66.risk.form.likelihood")}
              options={levelOptions}
              value={String(row.likelihood)}
              className="min-h-11"
              onChange={(e) => update(index, { likelihood: Number(e.target.value) })}
            />
            <Select
              label={t("m66.risk.form.severity")}
              options={levelOptions}
              value={String(row.severity)}
              className="min-h-11"
              onChange={(e) => update(index, { severity: Number(e.target.value) })}
            />
          </div>
          <Input
            label={t("m66.risk.form.controls")}
            value={row.controls}
            required
            className="min-h-11"
            onChange={(e) => update(index, { controls: e.target.value })}
          />
          {hazards.length > 1 && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              onClick={() => onChange(hazards.filter((_, i) => i !== index))}
            >
              {t("m66.risk.form.removeHazard")}
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        onClick={() => onChange([...hazards, { ...EMPTY_HAZARD }])}
      >
        {t("m66.risk.form.addHazard")}
      </Button>
      <Err msg={error} />
    </div>
  );
}

/** Online-only add risk assessment modal (`m66.trips.manage`). */
export function AddRiskAssessmentDialog({
  tripId,
  onNotice,
}: {
  readonly tripId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const addRisk = useAddRiskAssessment();
  const [open, setOpen] = useState(false);
  const [hazards, setHazards] = useState<readonly TripHazard[]>([{ ...EMPTY_HAZARD }]);
  const [fieldErr, setFieldErr] = useState<MessageKey | null>(null);
  const [submitErr, setSubmitErr] = useState<MessageKey | null>(null);
  if (!canManage) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitErr("m66.action.offline");
    const cleaned = cleanHazards(hazards);
    if (!cleaned) return setFieldErr("m66.risk.form.hazardsRequired");
    const parsed = RiskAssessmentInputSchema.safeParse({ tripId, hazards: cleaned });
    if (!parsed.success) return setSubmitErr("m66.action.invalid");
    setFieldErr(null);
    setSubmitErr(null);
    try {
      await addRisk.mutateAsync(parsed.data);
      setOpen(false);
      onNotice("m66.risk.added");
    } catch (err) {
      setSubmitErr(m66ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (
        next && (setHazards([{ ...EMPTY_HAZARD }]), setFieldErr(null), setSubmitErr(null)),
        setOpen(next)
      )}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t("m66.risk.add")}
        </Button>
      }
      title={t("m66.risk.addTitle")}
    >
      {open && (
        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
          <HazardsEditor hazards={hazards} onChange={setHazards} error={fieldErr} />
          <Err msg={submitErr} />
          <RiskFooter
            online={online}
            pending={addRisk.isPending}
            submitKey="m66.risk.form.save"
            onClose={() => setOpen(false)}
          />
        </form>
      )}
    </Modal>
  );
}

/** Online-only approve button on an unapproved risk assessment (`m66.trips.manage`). */
export function ApproveRiskAssessmentButton({
  assessment,
  onNotice,
}: {
  readonly assessment: RiskAssessment;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const approve = useApproveRiskAssessment();
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage || assessment.approvedAt !== null) return null;

  async function handleApprove() {
    if (!online) return setError("m66.action.offline");
    setError(null);
    try {
      await approve.mutateAsync({ assessmentId: assessment.id });
      onNotice("m66.risk.approvedNotice");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <div className="space-y-1">
      <Button
        type="button"
        variant="primary"
        size="sm"
        className="min-h-11"
        disabled={!online || approve.isPending}
        onClick={() => void handleApprove()}
      >
        {approve.isPending ? t("m66.action.saving") : t("m66.risk.approve")}
      </Button>
      <Err msg={error} />
    </div>
  );
}

/** Online-only human decision controls for a pending AI risk draft (`m66.trips.manage`, D192 rule 7). */
export function RiskDraftDecisionActions({
  draft,
  onNotice,
}: {
  readonly draft: TripAiDraft;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM66Permission("m66.trips.manage");
  const decide = useDecideTripAiDraft();
  const [editOpen, setEditOpen] = useState(false);
  const [hazards, setHazards] = useState<readonly TripHazard[]>(draft.hazards);
  const [fieldErr, setFieldErr] = useState<MessageKey | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  if (!canManage || draft.decision !== "pending") return null;

  async function submitSimple(decision: "accepted" | "rejected") {
    if (!online) return setError("m66.action.offline");
    const parsed = TripAiDraftDecisionInputSchema.safeParse({ decision });
    if (!parsed.success) return setError("m66.action.invalid");
    setError(null);
    try {
      await decide.mutateAsync({ draftId: draft.id, input: parsed.data });
      onNotice(decision === "accepted" ? "m66.draft.acceptedNotice" : "m66.draft.rejectedNotice");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  async function submitEdited(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setError("m66.action.offline");
    const cleaned = cleanHazards(hazards);
    if (!cleaned) return setFieldErr("m66.risk.form.hazardsRequired");
    const parsed = TripAiDraftDecisionInputSchema.safeParse({
      decision: "edited",
      hazards: cleaned,
    });
    if (!parsed.success) return setError("m66.action.invalid");
    setFieldErr(null);
    setError(null);
    try {
      await decide.mutateAsync({ draftId: draft.id, input: parsed.data });
      setEditOpen(false);
      onNotice("m66.draft.editedNotice");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <p className="text-body-sm text-text-secondary">{t("m66.draft.separateApprovalNote")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitSimple("accepted")}
        >
          {t("m66.draft.accept")}
        </Button>
        <Modal
          open={editOpen}
          onOpenChange={(next) => (
            next &&
              (setHazards(draft.hazards.map((h) => ({ ...h }))), setFieldErr(null), setError(null)),
            setEditOpen(next)
          )}
          trigger={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={!online || decide.isPending}
            >
              {t("m66.draft.editAccept")}
            </Button>
          }
          title={t("m66.draft.editAcceptTitle")}
        >
          {editOpen && (
            <form noValidate onSubmit={(e) => void submitEdited(e)} className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">{t("m66.draft.aiLabel")}</Badge>
                <span className="text-body-sm text-text-secondary">
                  {t("m66.draft.separateApprovalNote")}
                </span>
              </div>
              <HazardsEditor hazards={hazards} onChange={setHazards} error={fieldErr} />
              <Err msg={error} />
              <RiskFooter
                online={online}
                pending={decide.isPending}
                submitKey="m66.draft.editAccept"
                onClose={() => setEditOpen(false)}
              />
            </form>
          )}
        </Modal>
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitSimple("rejected")}
        >
          {t("m66.draft.reject")}
        </Button>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m66.action.offline")}</p>}
      {!editOpen && <Err msg={error} />}
    </div>
  );
}
