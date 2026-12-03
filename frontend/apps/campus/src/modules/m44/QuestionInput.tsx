import type { SurveyQuestion } from "@nexus/contracts";
import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { cn, Textarea } from "@nexus/ui-core";
import { useId } from "react";
import { useRuntime } from "../../app/TenantRuntime";

/** Local unsent answer state for one survey question. */
export interface AnswerDraft {
  readonly rating?: number | null;
  readonly optionIndexes?: readonly number[];
  readonly text?: string;
}

export interface QuestionInputProps {
  readonly question: SurveyQuestion;
  readonly value: AnswerDraft;
  readonly missing?: boolean;
  readonly disabled?: boolean;
  readonly onChange: (next: AnswerDraft) => void;
}

const OPTION_FOCUS =
  "h-4 w-4 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary focus-visible:ring-offset-2 focus-visible:ring-offset-bg-ground";

function toggleOption(current: readonly number[], index: number): number[] {
  return current.includes(index)
    ? current.filter((item) => item !== index)
    : [...current, index].sort((a, b) => a - b);
}

/** One survey question inside its own fieldset: rating, single choice, multiple choice or free text. */
export function QuestionInput({
  question,
  value,
  missing = false,
  disabled = false,
  onChange,
}: QuestionInputProps) {
  const t = useText();
  const prefix = useId();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const optionTone = (selected: boolean) =>
    cn(
      disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
      selected
        ? "border-brand-primary bg-brand-primary-subtle text-brand-primary-text"
        : "border-border-strong bg-bg-surface text-text-primary",
    );

  return (
    <fieldset
      disabled={disabled}
      className={cn(
        "min-w-0 space-y-3 rounded-md border bg-bg-surface p-4",
        missing ? "border-danger" : "border-border-default",
      )}
    >
      <legend className="break-words font-semibold text-text-primary">
        {question.prompt}{" "}
        <span
          className={cn(
            "ms-2 text-body-sm",
            question.required
              ? "font-semibold text-danger-text"
              : "font-normal text-text-secondary",
          )}
        >
          {t(question.required ? "m44.answer.required" : "common.optional")}
        </span>
      </legend>

      {question.type === "rating" && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: question.scaleMax }, (_, index) => {
            const score = index + 1;
            const id = `${prefix}-${score}`;
            const selected = value.rating === score;
            return (
              <label
                key={score}
                htmlFor={id}
                className={cn(
                  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border px-3 py-2 text-body font-medium transition-colors",
                  optionTone(selected),
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name={prefix}
                  value={score}
                  checked={selected}
                  disabled={disabled}
                  onChange={() => onChange({ rating: score })}
                  className={OPTION_FOCUS}
                />
                <span>{formatNumber(score, safe)}</span>
              </label>
            );
          })}
        </div>
      )}

      {question.type === "single_choice" && (
        <div className="space-y-2">
          {question.options.map((option, index) => {
            const id = `${prefix}-${index}`;
            const selected = value.optionIndexes?.[0] === index;
            return (
              <label
                key={option}
                htmlFor={id}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-body transition-colors",
                  optionTone(selected),
                )}
              >
                <input
                  id={id}
                  type="radio"
                  name={prefix}
                  value={index}
                  checked={selected}
                  disabled={disabled}
                  onChange={() => onChange({ optionIndexes: [index] })}
                  className={OPTION_FOCUS}
                />
                <span className="break-words">{option}</span>
              </label>
            );
          })}
        </div>
      )}

      {question.type === "multiple_choice" && (
        <div className="space-y-2">
          {question.options.map((option, index) => {
            const id = `${prefix}-${index}`;
            const current = value.optionIndexes ?? [];
            const selected = current.includes(index);
            return (
              <label
                key={option}
                htmlFor={id}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-md border px-3 py-2 text-body transition-colors",
                  optionTone(selected),
                )}
              >
                <input
                  id={id}
                  type="checkbox"
                  checked={selected}
                  disabled={disabled}
                  onChange={() => onChange({ optionIndexes: toggleOption(current, index) })}
                  className={OPTION_FOCUS}
                />
                <span className="break-words">{option}</span>
              </label>
            );
          })}
        </div>
      )}

      {question.type === "text" && (
        <Textarea
          id={`${prefix}-text`}
          label={t("m44.answer.textLabel")}
          value={value.text ?? ""}
          maxLength={question.maxLength}
          disabled={disabled}
          aria-required={question.required || undefined}
          aria-invalid={missing || undefined}
          description={
            <span aria-live="polite">
              {t("m44.answer.counter", {
                count: (value.text ?? "").length,
                max: question.maxLength,
              })}
            </span>
          }
          onChange={(e) => onChange({ text: e.target.value })}
        />
      )}

      {missing && <p className="text-body-sm text-danger-text">{t("common.required")}</p>}
    </fieldset>
  );
}
