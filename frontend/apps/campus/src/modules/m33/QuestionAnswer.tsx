import type { QuestionDelivery, TestAnswerInput } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { ApiRequestError, useSaveAnswer } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";

type Props = {
  item: QuestionDelivery;
  answer: TestAnswerInput;
  disabled: boolean;
  onChange: (answer: TestAnswerInput, debounce?: boolean) => void;
};

function parseNumber(raw: string, locale: string) {
  const formatter = new Intl.NumberFormat(locale);
  const parts = formatter.formatToParts(-1234567.8);
  const symbol = (type: Intl.NumberFormatPartTypes) => parts.find((p) => p.type === type)?.value;
  const group = symbol("group");
  let value = raw.trim().replace(/[\u061c\u200e\u200f]/g, "");
  for (let i = 0; i <= 9; i++) value = value.replaceAll(formatter.format(i), String(i));
  value = value.replace(symbol("minusSign") ?? "-", "-");
  if (group && value.includes(group)) {
    const integer = value.split(symbol("decimal") ?? ".")[0] ?? "";
    const groups = integer.replace(/^[+-]/, "").split(group);
    const digits = groups.join("");
    if (digits.length > 309 || !/^\d+$/.test(digits)) return NaN;
    // Validate grouping with this locale (including Indian lakh grouping).
    const expected = formatter.formatToParts(BigInt(digits)).filter((p) => p.type === "integer");
    if (expected.map((p) => p.value.length).join() !== groups.map((p) => p.length).join())
      return NaN;
    if (value.slice(integer.length).includes(group)) return NaN;
    value = value.replaceAll(group, "");
  }
  const decimal = symbol("decimal") ?? ".";
  if (decimal !== "." && value.includes(".")) return NaN;
  value = value.replace(decimal, ".");
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? Number(value) : NaN;
}

export function QuestionAnswer({ item, answer, disabled, onChange }: Props) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const id = useId();
  const [numericText, setNumericText] = useState<string | null>(null);
  const invalid =
    numericText !== null &&
    numericText.trim() !== "" &&
    !Number.isFinite(parseNumber(numericText, safeLocale));
  const selected = answer.selectedOptionIds;
  const fieldClass =
    "w-full rounded-md border border-border-default bg-bg-surface p-2 text-text-primary focus-visible:ring-2 focus-visible:ring-brand-primary";
  const options = item.options;
  const order = selected.length ? selected : options.map((option) => option.id);

  function move(index: number, step: number) {
    const next = [...order];
    next.splice(index + step, 0, ...next.splice(index, 1));
    onChange({ ...answer, selectedOptionIds: next });
  }

  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3">
      <legend id={id} lang={item.language} className="break-words font-semibold">
        {item.stem}
      </legend>
      {(item.kind === "single_choice" ||
        item.kind === "true_false" ||
        item.kind === "multiple_choice") &&
        options.map((option) => (
          <label key={option.id} className="flex items-start gap-2 break-words py-1">
            <input
              type={item.kind === "multiple_choice" ? "checkbox" : "radio"}
              name={id}
              checked={selected.includes(option.id)}
              onChange={(event) => {
                const ids =
                  item.kind !== "multiple_choice"
                    ? [option.id]
                    : event.target.checked
                      ? [...selected, option.id]
                      : selected.filter((entry) => entry !== option.id);
                onChange({ ...answer, selectedOptionIds: ids });
              }}
            />
            <span lang={item.language}>{option.text}</span>
          </label>
        ))}
      {item.kind === "short_text" && (
        <input
          aria-labelledby={id}
          className={fieldClass}
          maxLength={20000}
          value={answer.textAnswer ?? ""}
          onChange={(e) => onChange({ ...answer, textAnswer: e.target.value || null }, true)}
        />
      )}
      {item.kind === "essay" && (
        <textarea
          aria-labelledby={id}
          className={fieldClass}
          rows={5}
          maxLength={20000}
          value={answer.textAnswer ?? ""}
          onChange={(e) => onChange({ ...answer, textAnswer: e.target.value || null }, true)}
        />
      )}
      {item.kind === "numeric" && (
        <>
          <input
            aria-labelledby={id}
            aria-invalid={invalid}
            aria-describedby={invalid ? id + "-error" : undefined}
            className={fieldClass}
            inputMode="decimal"
            value={
              numericText ??
              (answer.numericAnswer === null
                ? ""
                : formatNumber(answer.numericAnswer, safeLocale, { maximumSignificantDigits: 17 }))
            }
            onChange={(e) => {
              const raw = e.target.value;
              setNumericText(raw);
              const number = raw.trim() === "" ? null : parseNumber(raw, safeLocale);
              if (number === null || Number.isFinite(number))
                onChange({ ...answer, numericAnswer: number });
            }}
          />
          {invalid && (
            <p role="alert" id={id + "-error"}>
              {t("m33.take.invalidNumber")}
            </p>
          )}
        </>
      )}
      {item.kind === "order" && (
        <>
          <ol className="space-y-2">
            {order.map((optionId, index) => {
              const option = options.find((entry) => entry.id === optionId)!;
              return (
                <li key={optionId} className="flex flex-wrap items-center gap-2">
                  <span lang={item.language} className="break-words">
                    {option.text}
                  </span>
                  <Button
                    disabled={disabled || index === 0}
                    aria-label={t("m33.take.moveUp", { option: option.text })}
                    onClick={() => move(index, -1)}
                  >
                    {t("m33.take.up")}
                  </Button>
                  <Button
                    disabled={disabled || index === order.length - 1}
                    aria-label={t("m33.take.moveDown", { option: option.text })}
                    onClick={() => move(index, 1)}
                  >
                    {t("m33.take.down")}
                  </Button>
                </li>
              );
            })}
          </ol>
          {!selected.length && (
            <Button onClick={() => onChange({ ...answer, selectedOptionIds: order })}>
              {t("m33.take.keepOrder")}
            </Button>
          )}
        </>
      )}
    </fieldset>
  );
}

type SaveState = "saving" | "saved" | "queued" | "failed";

// Flush every pending edit before the final submission, even when the learner
// has moved to another question during the text debounce.
export function useAnswerSaves(attemptId: string) {
  const { mutateAsync } = useSaveAnswer();
  const [states, setStates] = useState<Record<string, SaveState>>({});
  const [drafts, setDrafts] = useState<Record<string, TestAnswerInput>>({});
  const [expired, setExpired] = useState(false);
  const latest = useRef(new Map<string, TestAnswerInput>());
  const pending = useRef(new Map<string, { timer: number; send: () => void }>());
  const failed = useRef(new Set<string>());
  const chain = useRef(Promise.resolve());

  const save = (itemId: string, value: TestAnswerInput, debounce = false) => {
    // A resumed answer also has server metadata. Send only strict input fields.
    const { selectedOptionIds, textAnswer, numericAnswer, flagged } = value;
    const input = { selectedOptionIds, textAnswer, numericAnswer, flagged };
    latest.current.set(itemId, input);
    setDrafts((old) => ({ ...old, [itemId]: input }));
    setStates((old) => ({ ...old, [itemId]: "saving" }));
    for (const [otherId, entry] of pending.current) {
      if (otherId === itemId) continue;
      window.clearTimeout(entry.timer);
      entry.send();
    }
    const previous = pending.current.get(itemId);
    window.clearTimeout(previous?.timer);
    pending.current.delete(itemId);
    const send = () => {
      pending.current.delete(itemId);
      chain.current = chain.current.then(async () => {
        let state: SaveState;
        try {
          const result = await mutateAsync({ attemptId, itemId, input });
          state = result.queued ? "queued" : "saved";
          failed.current.delete(itemId);
        } catch (error) {
          state = "failed";
          failed.current.add(itemId);
          if (error instanceof ApiRequestError && error.status === 409) setExpired(true);
        }
        if (latest.current.get(itemId) === input) setStates((old) => ({ ...old, [itemId]: state }));
      });
    };
    if (debounce) pending.current.set(itemId, { timer: window.setTimeout(send, 800), send });
    else send();
  };

  const flush = useCallback(async () => {
    for (const { timer, send } of pending.current.values()) {
      window.clearTimeout(timer);
      send();
    }
    await chain.current;
    return failed.current.size === 0;
  }, []);

  useEffect(
    () => () => {
      void flush();
    },
    [flush],
  );
  return { drafts, states, expired, save, flush };
}
