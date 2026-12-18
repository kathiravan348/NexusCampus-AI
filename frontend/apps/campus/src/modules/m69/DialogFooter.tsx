import { useText, type MessageKey } from "@nexus/i18n";
import { Button } from "@nexus/ui-core";

/** Shared cancel + submit footer for M69 online-only dialogs (44px targets). */
export function DialogFooter({
  online,
  pending,
  submitKey,
  variant = "primary",
  onClose,
  onClick,
}: {
  readonly online: boolean;
  readonly pending: boolean;
  readonly submitKey: MessageKey;
  readonly variant?: "primary" | "danger";
  readonly onClose: () => void;
  readonly onClick?: () => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-wrap justify-end gap-2 pt-2">
      <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={onClose}>
        {t("m69.action.cancel")}
      </Button>
      <Button
        type={onClick ? "button" : "submit"}
        variant={variant}
        size="sm"
        className="min-h-11"
        disabled={!online || pending}
        onClick={onClick}
      >
        {t(submitKey)}
      </Button>
    </div>
  );
}
