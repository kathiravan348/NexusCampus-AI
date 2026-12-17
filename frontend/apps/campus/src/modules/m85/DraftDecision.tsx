import { EmergencyAiDecisionInputSchema, type EmergencyAiDraft } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideEmergencyAiDraft } from "@nexus/services";
import { Button, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { FormStatus, m85ErrorKey, serverFieldPaths, useM85Permission } from "./EventActions";

/**
 * Online-only decision controls for a `pending` AI emergency draft (`m85.emergency.manage` or
 * `m85.broadcast.send`, A-3…A-5). A draft can only be used in a broadcast after a person accepts or edits it.
 */
export function DraftDecision({
  draft,
  onNotice,
}: {
  readonly draft: EmergencyAiDraft;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM85Permission("m85.emergency.manage");
  const canBroadcast = useM85Permission("m85.broadcast.send");
  const decide = useDecideEmergencyAiDraft();
  const [editing, setEditing] = useState(false);
  const [editedText, setEditedText] = useState(draft.text);
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (draft.decision !== "pending" || (!canManage && !canBroadcast)) return null;

  async function submitDecision(decision: "accepted" | "rejected") {
    if (!online) return setSubmitError("m85.action.offline");
    setSubmitError(null);
    try {
      await decide.mutateAsync({ draftId: draft.id, input: { decision } });
      onNotice(decision === "accepted" ? "m85.draft.accepted" : "m85.draft.rejected");
    } catch (err) {
      setSubmitError(m85ErrorKey(err));
    }
  }

  async function handleEditSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m85.action.offline");
    const parsed = EmergencyAiDecisionInputSchema.safeParse({
      decision: "edited",
      text: editedText.trim(),
    });
    if (!parsed.success) {
      setFieldError("m85.draft.editRequired");
      setSubmitError(null);
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await decide.mutateAsync({ draftId: draft.id, input: parsed.data });
      setEditing(false);
      onNotice("m85.draft.edited");
    } catch (err) {
      if (serverFieldPaths(err).has("text")) setFieldError("m85.draft.editRequired");
      else setSubmitError(m85ErrorKey(err));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      {editing ? (
        <form noValidate onSubmit={(e) => void handleEditSubmit(e)} className="space-y-3">
          <Textarea
            label={t("m85.draft.editText")}
            value={editedText}
            required
            maxLength={2000}
            onChange={(e) => {
              setEditedText(e.target.value);
              setFieldError(null);
              setSubmitError(null);
            }}
            {...(fieldError ? { error: t(fieldError) } : {})}
          />
          <FormStatus online={online} error={submitError} />
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="primary"
              className="min-h-11"
              disabled={!online || decide.isPending}
            >
              {decide.isPending ? t("m85.action.saving") : t("m85.draft.saveEdit")}
            </Button>
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={decide.isPending}
              onClick={() => {
                setEditing(false);
                setEditedText(draft.text);
                setFieldError(null);
                setSubmitError(null);
              }}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              className="min-h-11"
              disabled={!online || decide.isPending}
              onClick={() => void submitDecision("accepted")}
            >
              {decide.isPending ? t("m85.action.saving") : t("m85.draft.accept")}
            </Button>
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={!online || decide.isPending}
              onClick={() => {
                setEditedText(draft.text);
                setFieldError(null);
                setSubmitError(null);
                setEditing(true);
              }}
            >
              {t("m85.draft.edit")}
            </Button>
            <Button
              variant="danger"
              className="min-h-11"
              disabled={!online || decide.isPending}
              onClick={() => void submitDecision("rejected")}
            >
              {t("m85.draft.reject")}
            </Button>
          </div>
          <FormStatus online={online} error={submitError} />
        </>
      )}
    </div>
  );
}
