import type { Institution } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { Button } from "@nexus/ui-core";

/** Field path of a refused save, `null` when the server named none. */
export function refusedPath(error: unknown): { path: string; conflict: boolean } | null {
  if (!(error instanceof ApiRequestError)) return null;
  const path = error.error.details?.[0]?.path;
  return path ? { path, conflict: error.status === 409 } : null;
}

export const institutionOptions = (institutions: readonly Institution[]) =>
  institutions.map((row) => ({ value: row.id, label: row.name }));

/** A form error: the field is empty, or its text is wrong. */
export const fieldKey = (value: string | undefined, invalid: MessageKey): MessageKey =>
  (value ?? "").trim() === "" ? "common.required" : invalid;

export function FormAlert({ messageKey }: { readonly messageKey: MessageKey | null }) {
  const t = useText();
  if (messageKey === null) return null;
  return (
    <p
      role="alert"
      className="rounded-md border border-danger bg-danger-subtle px-3 py-2 text-body-sm font-medium text-danger-text"
    >
      {t(messageKey)}
    </p>
  );
}

/** Footer of the structure dialogs: cancel, and a submit that needs a connection. */
export function FormFooter({
  form,
  online,
  busy,
  submitLabel,
  disabled = false,
  onClose,
}: {
  readonly form: string;
  readonly online: boolean;
  readonly busy: boolean;
  readonly submitLabel: string;
  readonly disabled?: boolean;
  readonly onClose: () => void;
}) {
  const t = useText();
  return (
    <>
      {!online && (
        <p role="status" className="me-auto text-body-sm text-text-secondary">
          {t("common.offline")}
        </p>
      )}
      <Button type="button" variant="secondary" onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button type="submit" form={form} loading={busy} disabled={!online || disabled}>
        {submitLabel}
      </Button>
    </>
  );
}
