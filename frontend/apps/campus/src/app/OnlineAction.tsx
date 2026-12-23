import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useState, type ReactNode } from "react";
import { useOnline } from "./RouteGuard";

/** One fixed text per kind of failure; the server's own words are never shown (V-7). */
function failureKey(error: unknown): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "common.action.conflict";
    if (error.status === 403) return "common.action.forbidden";
    if (error.status === 404) return "common.action.notFound";
    if (error.status === 400 || error.status === 422) return "common.action.invalid";
  }
  return "common.action.failed";
}

/** Runs one online write at a time and remembers how it ended. */
export function useOnlineAction() {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ readonly ok: boolean; readonly key: MessageKey }>();
  async function run(write: () => Promise<unknown>, done: MessageKey): Promise<boolean> {
    if (busy) return false;
    if (!online) {
      setResult({ ok: false, key: "common.action.offline" });
      return false;
    }
    setBusy(true);
    setResult(undefined);
    try {
      await write();
      setResult({ ok: true, key: done });
      return true;
    } catch (error) {
      setResult({ ok: false, key: failureKey(error) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { run, busy, disabled: busy || !online, result };
}

export type OnlineAction = ReturnType<typeof useOnlineAction>;

/** Says how the last action ended. */
export function ActionResult({ action }: { readonly action: OnlineAction }) {
  const t = useText();
  if (!action.result) return null;
  const { ok, key } = action.result;
  return (
    <p
      role={ok ? "status" : "alert"}
      className={ok ? "text-body-sm text-text-secondary" : "text-body-sm text-danger-text"}
    >
      {t(key)}
    </p>
  );
}

/** A button that asks before it acts, for steps that cannot be taken back. */
export function ConfirmButton({
  action,
  label,
  confirmLabel = label,
  title,
  description,
  onConfirm,
  onOpen,
  ready = true,
  danger = false,
  keepOnFailure = false,
  children,
}: {
  readonly action: OnlineAction;
  readonly label: string;
  /** The button in the dialog, when it says something else than the one that opens it. */
  readonly confirmLabel?: string;
  readonly title: string;
  readonly description: string;
  readonly onConfirm: () => Promise<boolean>;
  /** Called when the dialog opens, to start its fields afresh. */
  readonly onOpen?: () => void;
  /** False while the fields hold something that cannot be saved. */
  readonly ready?: boolean;
  readonly danger?: boolean;
  /** Keeps the dialog, and what was typed into it, when saving did not work. */
  readonly keepOnFailure?: boolean;
  readonly children?: ReactNode;
}) {
  const t = useText();
  const [open, setOpen] = useState(false);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (next) onOpen?.();
        setOpen(next);
      }}
      trigger={
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={action.disabled}
        >
          {label}
        </Button>
      }
      title={title}
      description={description}
    >
      {children}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          disabled={action.busy}
          onClick={() => setOpen(false)}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="button"
          variant={danger ? "danger" : "primary"}
          className="min-h-11"
          disabled={action.disabled || !ready}
          onClick={() => void onConfirm().then((ok) => setOpen(keepOnFailure && !ok))}
        >
          {action.busy ? t("common.action.saving") : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}
