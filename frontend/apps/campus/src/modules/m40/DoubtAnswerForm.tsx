import { DoubtAnswerInputSchema } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useAnswerDoubt } from "@nexus/services";
import { Button, Textarea } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";

const MAX_TEXT = 4000;

/** A teacher's answer to an open or AI-answered doubt (NEX-308). Online only; errors never echo the text (V-7). */
export function DoubtAnswerForm({ doubtId }: { doubtId: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const online = useOnline();
  const answer = useAnswerDoubt();
  const [text, setText] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [sent, setSent] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (answer.isPending) return;
    const parsed = DoubtAnswerInputSchema.safeParse({ text });
    if (!parsed.success || text.trim().length > MAX_TEXT) return setError("m40.answer.invalid");
    setError(null);
    setSent(false);
    try {
      await answer.mutateAsync({ doubtId, input: parsed.data });
      setText("");
      setSent(true);
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : 0;
      setError(
        status === 409
          ? "m40.doubt.conflict"
          : status === 422
            ? "m40.answer.invalid"
            : "m40.action.failed",
      );
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="space-y-2">
      <Textarea
        label={t("m40.answer.label")}
        rows={3}
        required
        maxLength={MAX_TEXT}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setSent(false);
        }}
        description={t("m40.answer.counter", {
          count: formatNumber(text.length, safe),
          max: formatNumber(MAX_TEXT, safe),
        })}
        {...(error === "m40.answer.invalid" && { error: t(error) })}
      />
      {error && error !== "m40.answer.invalid" && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {sent && (
        <p role="status" className="text-body-sm text-text-primary">
          {t("m40.answer.sent")}
        </p>
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m40.action.offline")}</p>}
      <Button type="submit" className="min-h-11" disabled={!online || answer.isPending}>
        {answer.isPending ? t("m40.action.saving") : t("m40.answer.submit")}
      </Button>
    </form>
  );
}
