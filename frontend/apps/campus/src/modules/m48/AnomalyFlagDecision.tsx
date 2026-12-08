import { AnomalyFlagDecisionInputSchema, type PayrollAnomalyFlag } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useDecideAnomalyFlag } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m48ErrorKey, useM48Permission } from "./actionError";

const NOTE_MAX = 500;

function DismissFlagForm({
  flagId,
  onClose,
  onSuccess,
}: {
  readonly flagId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const decide = useDecideAnomalyFlag();
  const [note, setNote] = useState("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m48.action.offline");
      return;
    }
    const trimmed = note.trim();
    if (trimmed.length === 0) {
      setFieldError("m48.flagAction.noteRequired");
      setSubmitError(null);
      return;
    }
    if (trimmed.length > NOTE_MAX) {
      setFieldError("m48.flagAction.noteTooLong");
      setSubmitError(null);
      return;
    }
    const parsed = AnomalyFlagDecisionInputSchema.safeParse({
      resolution: "dismissed",
      note: trimmed,
    });
    if (!parsed.success) {
      setSubmitError("m48.action.invalid");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await decide.mutateAsync({ flagId, input: parsed.data });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m48ErrorKey(err, "m48.flagAction.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Textarea
        label={t("m48.flagAction.noteLabel")}
        description={t("m48.flagAction.noteHint")}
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
      {!online && <p className="text-body-sm text-text-secondary">{t("m48.action.offline")}</p>}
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
          {decide.isPending ? t("m48.action.saving") : t("m48.flagAction.dismissSubmit")}
        </Button>
      </div>
    </form>
  );
}

export interface AnomalyFlagDecisionProps {
  readonly flagId: string;
  readonly resolution: PayrollAnomalyFlag["resolution"];
  readonly onNotice: (key: MessageKey) => void;
}

/** Human decision controls on an open AI payroll anomaly flag (`m48.payroll.run`). */
export function AnomalyFlagDecision({ flagId, resolution, onNotice }: AnomalyFlagDecisionProps) {
  const t = useText();
  const online = useOnline();
  const canRun = useM48Permission("m48.payroll.run");
  const decide = useDecideAnomalyFlag();
  const [dismissOpen, setDismissOpen] = useState(false);
  const [confirmError, setConfirmError] = useState<MessageKey | null>(null);

  if (!canRun || resolution !== "open") return null;

  async function handleConfirmIssue() {
    if (!online) {
      setConfirmError("m48.action.offline");
      return;
    }
    const parsed = AnomalyFlagDecisionInputSchema.safeParse({
      resolution: "confirmed_issue",
      note: null,
    });
    if (!parsed.success) {
      setConfirmError("m48.action.invalid");
      return;
    }
    setConfirmError(null);
    try {
      await decide.mutateAsync({ flagId, input: parsed.data });
      onNotice("m48.flagAction.confirmed");
    } catch (err) {
      setConfirmError(m48ErrorKey(err, "m48.flagAction.conflict"));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={!online || decide.isPending}
          onClick={() => void handleConfirmIssue()}
        >
          {decide.isPending ? t("m48.action.saving") : t("m48.flagAction.confirmIssue")}
        </Button>
        <Modal
          open={dismissOpen}
          onOpenChange={setDismissOpen}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={!online || decide.isPending}>
              {t("m48.flagAction.dismiss")}
            </Button>
          }
          title={t("m48.flagAction.dismissTitle")}
          description={t("m48.flagAction.dismissDescription")}
        >
          {dismissOpen && (
            <DismissFlagForm
              flagId={flagId}
              onClose={() => setDismissOpen(false)}
              onSuccess={() => onNotice("m48.flagAction.dismissed")}
            />
          )}
        </Modal>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m48.action.offline")}</p>}
      {confirmError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(confirmError)}
        </p>
      )}
    </div>
  );
}
