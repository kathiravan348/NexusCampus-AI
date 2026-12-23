import type { EdgeCodeIssued } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { Button, Input, Modal } from "@nexus/ui-core";
import { useFormats } from "./shared";

/** Shows a joining code once. It is only in the parent's state, which forgets it when this closes (D276). */
export function CodeDialog({
  issued,
  onClose,
}: {
  readonly issued: EdgeCodeIssued | null;
  readonly onClose: () => void;
}) {
  const t = useText();
  const { time } = useFormats();
  if (issued === null) return null;
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("m79.code.title")}
      description={t("m79.code.body")}
    >
      <div className="space-y-3">
        <Input
          label={t("m79.code.label")}
          className="min-h-11 font-mono"
          dir="ltr"
          readOnly
          autoComplete="off"
          value={issued.code}
          onFocus={(event) => event.target.select()}
        />
        <p>{t("m79.enrolment.expires", { time: time(issued.expiresAt) })}</p>
        <Button className="min-h-11" onClick={onClose}>
          {t("m79.code.done")}
        </Button>
      </div>
    </Modal>
  );
}
