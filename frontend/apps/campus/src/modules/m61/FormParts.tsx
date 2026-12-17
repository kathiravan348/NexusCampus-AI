import { useText, type MessageKey } from "@nexus/i18n";
import { Button, Modal } from "@nexus/ui-core";
import { useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useM61Permission } from "./actionError";

/** Shared M61 form submit / cancel footer and inline alert (no health text, V-7). */
export function M61FormFooter({
  pending,
  submitKey,
  submitDisabled,
  error,
  onClose,
}: {
  readonly pending: boolean;
  readonly submitKey: MessageKey;
  readonly submitDisabled?: boolean;
  readonly error: MessageKey | null;
  readonly onClose: () => void;
}) {
  const t = useText();
  return (
    <>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={pending || submitDisabled}
        >
          {pending ? t("m61.action.saving") : t(submitKey)}
        </Button>
      </div>
    </>
  );
}

/** Shared online-only modal trigger for `m61.health.record` care actions (disables offline). */
export function OnlineCareModal({
  labelKey,
  titleKey,
  descKey,
  variant = "primary",
  children,
}: {
  readonly labelKey: MessageKey;
  readonly titleKey: MessageKey;
  readonly descKey: MessageKey;
  readonly variant?: "primary" | "secondary";
  readonly children: (close: () => void) => ReactNode;
}) {
  const t = useText();
  const canRecord = useM61Permission("m61.health.record");
  const online = useOnline();
  const [open, setOpen] = useState(false);
  if (!canRecord) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant={variant} className="min-h-11" disabled={!online}>
            {t(labelKey)}
          </Button>
        }
        title={t(titleKey)}
        description={t(descKey)}
      >
        {open && children(() => setOpen(false))}
      </Modal>
      {!online && (
        <span className="text-body-sm text-text-secondary">{t("m61.action.offline")}</span>
      )}
    </div>
  );
}
