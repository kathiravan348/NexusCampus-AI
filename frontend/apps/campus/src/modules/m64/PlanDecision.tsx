import { EventPlanDecisionInputSchema, type EventPlanDraft } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideEventPlan } from "@nexus/services";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m64ErrorKey, useM64Permission } from "./actionError";

interface DraftSection {
  readonly title: string;
  readonly body: string;
}

function EditPlanForm({
  draft,
  onClose,
  onSuccess,
}: {
  readonly draft: EventPlanDraft;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideEventPlan();
  const [sections, setSections] = useState<readonly DraftSection[]>(() =>
    draft.sections.map((s) => ({ title: s.title, body: s.body })),
  );
  const [sectionError, setSectionError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  function updateSection(index: number, patch: Partial<DraftSection>) {
    setSections((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    setSectionError(null);
    setSubmitError(null);
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!online) return setSubmitError("m64.action.offline");

    const cleaned = sections.map((s) => ({ title: s.title.trim(), body: s.body.trim() }));
    if (cleaned.some((s) => !s.title || !s.body)) {
      return (setSectionError("m64.draft.edit.sectionRequired"), setSubmitError(null));
    }

    const parsed = EventPlanDecisionInputSchema.safeParse({
      decision: "edited",
      sections: cleaned,
    });
    if (!parsed.success) return setSubmitError("m64.action.invalid");

    setSectionError(null);
    setSubmitError(null);
    try {
      await decide.mutateAsync({ draftId: draft.id, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m64ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      {sections.map((section, index) => (
        <div key={index} className="space-y-2 rounded-md border border-border-default p-3">
          <Input
            type="text"
            label={t("m64.draft.edit.sectionTitle", { number: index + 1 })}
            value={section.title}
            required
            maxLength={80}
            className="min-h-11"
            onChange={(e) => updateSection(index, { title: e.target.value })}
          />
          <Input
            type="text"
            label={t("m64.draft.edit.sectionBody", { number: index + 1 })}
            value={section.body}
            required
            maxLength={2000}
            className="min-h-11"
            onChange={(e) => updateSection(index, { body: e.target.value })}
          />
        </div>
      ))}
      {sectionError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(sectionError)}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m64.action.offline")}</p>}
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
          variant="primary"
          className="min-h-11"
          disabled={!online || decide.isPending}
        >
          {decide.isPending ? t("m64.action.saving") : t("m64.draft.edit.save")}
        </Button>
      </div>
    </form>
  );
}

/**
 * Online-only human decision controls for a pending AI event plan draft (`m64.events.manage`).
 * Decided drafts show no controls; accepting creates nothing automatically (A-3).
 */
export function PlanDecision({
  draft,
  onNotice,
}: {
  readonly draft: EventPlanDraft;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM64Permission("m64.events.manage");
  const decide = useDecideEventPlan();
  const [editOpen, setEditOpen] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canManage || draft.decision !== "pending") return null;

  async function submitDecision(decision: "accepted" | "rejected") {
    if (!online) return setError("m64.action.offline");
    setError(null);
    try {
      await decide.mutateAsync({ draftId: draft.id, input: { decision } });
      onNotice(decision === "accepted" ? "m64.draft.accepted" : "m64.draft.rejected");
    } catch (err) {
      setError(m64ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="primary"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("accepted")}
        >
          {t("m64.draft.accept")}
        </Button>
        <Modal
          open={editOpen}
          onOpenChange={setEditOpen}
          trigger={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={!online || decide.isPending}
            >
              {t("m64.draft.edit.open")}
            </Button>
          }
          title={t("m64.draft.edit.title")}
          description={t("m64.draft.edit.description")}
        >
          {editOpen && (
            <EditPlanForm
              draft={draft}
              onClose={() => setEditOpen(false)}
              onSuccess={() => onNotice("m64.draft.edited")}
            />
          )}
        </Modal>
        <Button
          type="button"
          variant="danger"
          size="sm"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void submitDecision("rejected")}
        >
          {t("m64.draft.reject")}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
