import {
  CrisisLogEntryInputSchema,
  CrisisLogKindSchema,
  type CrisisLogKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddCrisisLogEntry } from "@nexus/services";
import { Button, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { FormStatus, m85ErrorKey, serverFieldPaths, useM85Permission } from "./EventActions";

/**
 * Append-only crisis command log entry form (M85, `m85.emergency.manage`, online only).
 * V-7: never echoes entry text in a toast or live region.
 */
export function CrisisLogForm({
  eventId,
  onNotice,
}: {
  readonly eventId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM85Permission("m85.emergency.manage");
  const addEntry = useAddCrisisLogEntry();
  const [kind, setKind] = useState<CrisisLogKind>("update");
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (!canManage) return null;

  const kindOptions = CrisisLogKindSchema.options.map((value) => ({
    value,
    label: t(`m85.crisis.kind.${value}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m85.action.offline");
    const parsed = CrisisLogEntryInputSchema.safeParse({
      eventId,
      kind,
      text: text.trim(),
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
      if (paths.has("text")) {
        setFieldError("m85.crisis.add.textRequired");
        setSubmitError(null);
      } else {
        setSubmitError("m85.action.invalid");
      }
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await addEntry.mutateAsync(parsed.data);
      setText("");
      onNotice("m85.crisis.added");
    } catch (err) {
      if (serverFieldPaths(err).has("text")) setFieldError("m85.crisis.add.textRequired");
      else setSubmitError(m85ErrorKey(err));
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(event)}
      className="space-y-3 rounded-lg border border-border-default p-3"
    >
      <h3 className="text-body font-semibold text-text-primary">{t("m85.crisis.add.heading")}</h3>
      <div className="max-w-xs">
        <Select
          label={t("m85.crisis.add.kind")}
          options={kindOptions}
          value={kind}
          className="min-h-11"
          onChange={(event) => setKind(event.target.value as CrisisLogKind)}
        />
      </div>
      <Textarea
        label={t("m85.crisis.add.text")}
        value={text}
        required
        maxLength={1000}
        onChange={(event) => {
          setText(event.target.value);
          setFieldError(null);
          setSubmitError(null);
        }}
        {...(fieldError ? { error: t(fieldError) } : {})}
      />
      <FormStatus online={online} error={submitError} />
      <div>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || addEntry.isPending}
        >
          {addEntry.isPending ? t("m85.action.saving") : t("m85.crisis.add.submit")}
        </Button>
      </div>
    </form>
  );
}
