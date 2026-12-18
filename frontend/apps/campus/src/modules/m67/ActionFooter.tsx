import { useText, type MessageKey } from "@nexus/i18n";
import { Button } from "@nexus/ui-core";

/** Cancel + confirm buttons for the M67 dialogs; confirm is disabled offline or while saving. */
export function ActionFooter({
  online,
  pending,
  variant,
  submitType,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  readonly online: boolean;
  readonly pending: boolean;
  readonly variant: "primary" | "danger";
  readonly submitType?: "submit" | "button";
  readonly confirmLabel: MessageKey;
  readonly onCancel: () => void;
  readonly onConfirm?: () => void;
}) {
  const t = useText();
  return (
    <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        disabled={pending}
        onClick={onCancel}
      >
        {t("common.cancel")}
      </Button>
      <Button
        type={submitType ?? "button"}
        variant={variant}
        className="min-h-11"
        disabled={!online || pending}
        {...(onConfirm ? { onClick: onConfirm } : {})}
      >
        {pending ? t("m67.action.saving") : t(confirmLabel)}
      </Button>
    </div>
  );
}
