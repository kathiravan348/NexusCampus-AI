import { useText, type MessageKey } from "@nexus/i18n";
import { useRevokeCredential } from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m45ErrorKey } from "./ShareToggle";

const MAX_REASON = 300;

interface RevokeFormProps {
  readonly credentialId: string;
  readonly onClose: () => void;
}

function RevokeForm({ credentialId, onClose }: RevokeFormProps) {
  const t = useText();
  const online = useOnline();
  const revoke = useRevokeCredential();
  const counterId = useId();
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m45.action.offline");
      return;
    }
    const trimmed = reason.trim();
    if (trimmed.length === 0) {
      setFieldError("m45.revoke.reasonRequired");
      return;
    }
    if (trimmed.length > MAX_REASON) {
      setFieldError("m45.revoke.reasonTooLong");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await revoke.mutateAsync({ credentialId, input: { reason: trimmed } });
      onClose();
    } catch (err) {
      setSubmitError(m45ErrorKey(err, "m45.revoke.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <div className="space-y-1">
        <Textarea
          label={t("m45.revoke.reason")}
          value={reason}
          maxLength={MAX_REASON}
          required
          aria-describedby={counterId}
          onChange={(event) => {
            setReason(event.target.value);
            setFieldError(null);
            setSubmitError(null);
          }}
          {...(fieldError ? { error: t(fieldError) } : {})}
        />
        <p id={counterId} aria-live="polite" className="text-body-sm text-text-secondary">
          {t("m45.revoke.counter", { count: reason.length, max: MAX_REASON })}
        </p>
      </div>
      {!online && <p className="text-body-sm text-text-secondary">{t("m45.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={revoke.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="danger"
          className="min-h-11"
          disabled={!online || revoke.isPending}
        >
          {revoke.isPending ? t("m45.action.saving") : t("m45.revoke.submit")}
        </Button>
      </div>
    </form>
  );
}

export interface RevokeCredentialDialogProps {
  readonly credentialId: string;
  readonly credentialName: string;
  readonly describedBy?: string;
}

/**
 * Issuer dialog to revoke an issued credential with a reason (NEX-317, D111).
 * Names only the credential (never learner details), traps focus while open, and returns focus on close.
 */
export function RevokeCredentialDialog({
  credentialId,
  credentialName,
  describedBy,
}: RevokeCredentialDialogProps) {
  const t = useText();
  const online = useOnline();
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-2 pt-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            variant="secondary"
            className="min-h-11"
            disabled={!online}
            {...(describedBy ? { "aria-describedby": describedBy } : {})}
          >
            {t("m45.revoke.open")}
          </Button>
        }
        title={t("m45.revoke.title")}
        description={t("m45.revoke.confirm", { credential: credentialName })}
      >
        {open && <RevokeForm credentialId={credentialId} onClose={() => setOpen(false)} />}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m45.action.offline")}</p>}
    </div>
  );
}
