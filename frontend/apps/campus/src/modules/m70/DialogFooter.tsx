import { useText, type MessageKey } from "@nexus/i18n";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import {
  createContext,
  Fragment,
  useContext,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { useOnline } from "../../app/RouteGuard";
import { m70ErrorKey, serverFields, useM70Permission } from "./actionError";

export type Field = {
  name: string;
  label: MessageKey;
  initial?: string;
  type?: "text" | "email" | "number" | "date" | "datetime-local" | "textarea";
  options?: readonly { value: string; label: string }[];
  /** Draws the field itself, e.g. to find one of many learners. */
  render?: (field: { value: string; onChange: (value: string) => void }) => ReactNode;
};

export type Values = Record<string, string>;
export type ParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: readonly { path: readonly PropertyKey[] }[] } };

export function DialogFooter({
  pending,
  onClose,
  submitKey,
}: {
  pending: boolean;
  onClose: () => void;
  submitKey: MessageKey;
}) {
  const t = useText();
  const online = useOnline();
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button
        type="button"
        variant="secondary"
        className="min-h-11"
        onClick={onClose}
        disabled={pending}
      >
        {t("m70.action.cancel")}
      </Button>
      <Button type="submit" className="min-h-11" disabled={!online || pending}>
        {t(submitKey)}
      </Button>
    </div>
  );
}

const NoticeContext = createContext<() => void>(() => undefined);

/** Keep the fixed success notice mounted even if a decision removes its action buttons. */
export function WriteNotice({ children }: { children: ReactNode }) {
  const t = useText();
  const [saved, setSaved] = useState(0);
  return (
    <NoticeContext.Provider value={() => setSaved((count) => count + 1)}>
      {saved > 0 && (
        <p key={saved} role="status" className="text-body-sm">
          {t("m70.action.saved")}
        </p>
      )}
      {children}
    </NoticeContext.Provider>
  );
}

export function WriteDialog({
  permission,
  label,
  children,
}: {
  permission: string;
  label: MessageKey;
  children: (close: (saved?: boolean) => void) => ReactNode;
}) {
  const t = useText();
  const online = useOnline();
  const allowed = useM70Permission(permission);
  const [open, setOpen] = useState(false);
  const onSaved = useContext(NoticeContext);
  if (!allowed) return null;

  return (
    <div className="inline-flex flex-col gap-1">
      <Modal
        open={open}
        onOpenChange={setOpen}
        title={t(label)}
        trigger={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online}
          >
            {t(label)}
          </Button>
        }
      >
        {open &&
          children((success) => {
            setOpen(false);
            if (success) onSaved();
          })}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m70.page.offline")}</p>}
    </div>
  );
}

/** Parse inputs before sending and show only fixed translated field and request errors. */
export function WriteForm<T>({
  fields = [],
  parse,
  save,
  close,
  note,
  conflict,
  submitKey = "m70.action.save",
}: {
  fields?: readonly Field[];
  parse: (values: Values) => ParseResult<T>;
  save: (data: T) => Promise<unknown>;
  close: (saved?: boolean) => void;
  note?: MessageKey;
  conflict?: MessageKey;
  submitKey?: MessageKey;
}) {
  const t = useText();
  const online = useOnline();
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(fields.map((field) => [field.name, field.initial ?? ""])),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState<MessageKey>();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online || pending) return;
    setError(undefined);
    const result = parse(values);
    if (!result.success) {
      setErrors(result.error.issues.map((issue) => String(issue.path[0] ?? "")));
      setError("m70.action.invalid");
      return;
    }

    setErrors([]);
    setPending(true);
    try {
      await save(result.data);
      close(true);
    } catch (err) {
      setErrors(serverFields(err));
      setError(m70ErrorKey(err, conflict));
    } finally {
      setPending(false);
    }
  }

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="space-y-3">
      {note && <p>{t(note)}</p>}
      {fields.map((field) => {
        const value = values[field.name] ?? "";
        const change = (next: string) => setValues((prev) => ({ ...prev, [field.name]: next }));
        if (field.render)
          return <Fragment key={field.name}>{field.render({ value, onChange: change })}</Fragment>;
        const props = {
          className: "min-h-11",
          label: t(field.label),
          value,
          error: errors.includes(field.name) ? t("m70.action.invalidField") : undefined,
          onChange: (
            event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
          ) => change(event.target.value),
        };
        if (field.options)
          return <Select key={field.name} {...props} options={[...field.options]} />;
        if (field.type === "textarea") return <Textarea key={field.name} {...props} />;
        return <Input key={field.name} {...props} type={field.type ?? "text"} />;
      })}
      {error && (
        <p role="alert" className="text-danger-text">
          {t(error)}
        </p>
      )}
      {!online && <p>{t("m70.page.offline")}</p>}
      <DialogFooter pending={pending} onClose={() => close()} submitKey={submitKey} />
    </form>
  );
}
