import {
  TripAiDraftDecisionInputSchema,
  type TripAiDraft,
  type TripHazard,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideTripAiDraft } from "@nexus/services";
import { Badge, Button, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m66ErrorKey, useM66Permission } from "./actionError";
import { cleanHazards, Err, HazardsEditor, RiskFooter } from "./RiskDialogs";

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
