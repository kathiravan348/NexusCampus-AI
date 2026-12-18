import {
  SafeguardingChronologyInputSchema,
  SafeguardingEntryKindSchema,
  type SafeguardingCase,
  type SafeguardingEntryKind,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddChronologyEntry } from "@nexus/services";
import { Input, Select, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { localInputNow, localInputToUtcIso } from "../m61/validation";
import { m62ErrorKey, m62FieldPaths } from "./actionError";
import { M62FormFooter, OnlineActionModal } from "./PointForm";
import { enumOpts, type NoticeFn } from "./SafeguardingForms";

function AddChronologyFields({
  caseId,
  onClose,
  onNotice,
}: {
  readonly caseId: string;
  readonly onClose: () => void;
  readonly onNotice: NoticeFn;
}) {
  const t = useText();
  const addEntry = useAddChronologyEntry();
  const [kind, setKind] = useState<SafeguardingEntryKind>("action");
  const [at, setAt] = useState(localInputNow);
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"at" | "text", MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields: Partial<Record<"at" | "text", MessageKey>> = {};
    const atIso = localInputToUtcIso(at);
    if (!atIso || Date.parse(atIso) > Date.now() + 300_000) fields.at = "m62.chronology.atInvalid";
    if (!text.trim()) fields.text = "m62.chronology.textRequired";
    if (Object.keys(fields).length > 0) {
      setErrors(fields);
      return setSubmitError(null);
    }
    const parsed = SafeguardingChronologyInputSchema.safeParse({
      kind,
      at: atIso,
      text: text.trim(),
    });
    if (!parsed.success) return setSubmitError("m62.action.invalid");
    setErrors({});
    setSubmitError(null);
    try {
      await addEntry.mutateAsync({ caseId, input: parsed.data });
      onClose();
      onNotice("m62.chronology.added");
    } catch (err) {
      const paths = m62FieldPaths(err);
      const srv: Partial<Record<"at" | "text", MessageKey>> = {};
      if (paths.has("at")) srv.at = "m62.chronology.atInvalid";
      if (paths.has("text")) srv.text = "m62.chronology.textRequired";
      if (Object.keys(srv).length > 0) setErrors(srv);
      else setSubmitError(m62ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void onSubmit(e)} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          label={t("m62.chronology.kindLabel")}
          options={enumOpts(SafeguardingEntryKindSchema.options, "m62.chronology.kind", t)}
          value={kind}
          className="min-h-11"
          onChange={(e) => setKind(e.target.value as SafeguardingEntryKind)}
        />
        <Input
          type="datetime-local"
          label={t("m62.chronology.atLabel")}
          value={at}
          required
          className="min-h-11"
          onChange={(e) => {
            setAt(e.target.value);
            setErrors((p) => ({ ...p, at: undefined }));
          }}
          {...(errors.at ? { error: t(errors.at) } : {})}
        />
      </div>
      <Textarea
        label={t("m62.chronology.textLabel")}
        value={text}
        required
        maxLength={4000}
        onChange={(e) => {
          setText(e.target.value);
          setErrors((p) => ({ ...p, text: undefined }));
        }}
        {...(errors.text ? { error: t(errors.text) } : {})}
      />
      <M62FormFooter
        pending={addEntry.isPending}
        submitKey="m62.chronology.addAction"
        error={submitError}
        onClose={onClose}
      />
    </form>
  );
}

/** Online-only modal to append a chronology entry to an open safeguarding case. */
export function AddChronologyModal({
  item,
  onNotice,
}: {
  readonly item: SafeguardingCase;
  readonly onNotice: NoticeFn;
}) {
  if (item.status === "closed") return null;
  return (
    <OnlineActionModal
      permission="m62.safeguarding.manage"
      labelKey="m62.chronology.addAction"
      titleKey="m62.chronology.addTitle"
      descKey="m62.chronology.addDescription"
    >
      {(close) => <AddChronologyFields caseId={item.id} onClose={close} onNotice={onNotice} />}
    </OnlineActionModal>
  );
}
