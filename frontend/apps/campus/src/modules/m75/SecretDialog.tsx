import { useText } from "@nexus/i18n";
import { Button, Input, Modal, useToast } from "@nexus/ui-core";

export interface IssuedSecret {
  readonly secret: string;
  /** The public id that belongs to the secret, if there is one. */
  readonly clientId?: string;
}

/** Shows a new secret once. It is only in the parent's state, which forgets it when this closes (D270). */
export function SecretDialog({
  issued,
  onClose,
}: {
  readonly issued: IssuedSecret | null;
  readonly onClose: () => void;
}) {
  const t = useText();
  const toast = useToast();
  if (issued === null) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.secret);
      toast.show({ tone: "success", title: t("m75.secret.copied") });
    } catch {
      toast.show({ tone: "danger", title: t("m75.secret.copyFailed") });
    }
  };
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("m75.secret.title")}
      description={t("m75.secret.body")}
    >
      <div className="space-y-3">
        {issued.clientId !== undefined && (
          <p>
            {t("m75.client.id")} <code className="break-all">{issued.clientId}</code>
          </p>
        )}
        <Input
          label={t("m75.secret.label")}
          className="min-h-11 font-mono"
          readOnly
          autoComplete="off"
          value={issued.secret}
          onFocus={(event) => event.target.select()}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" className="min-h-11" onClick={() => void copy()}>
            {t("m75.secret.copy")}
          </Button>
          <Button className="min-h-11" onClick={onClose}>
            {t("m75.secret.done")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
