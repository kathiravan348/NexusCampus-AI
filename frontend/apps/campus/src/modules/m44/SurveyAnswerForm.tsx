import { SurveyResponseInputSchema, type Survey, type SurveyAnswer } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useAnswerSurvey } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { QuestionInput, type AnswerDraft } from "./QuestionInput";

const EMPTY_DRAFT: AnswerDraft = {};

interface BuiltAnswers {
  readonly answers: SurveyAnswer[];
  readonly missing: Set<string>;
  readonly tooLong: boolean;
}

function buildAnswers(survey: Survey, drafts: Readonly<Record<string, AnswerDraft>>): BuiltAnswers {
  const answers: SurveyAnswer[] = [];
  const missing = new Set<string>();
  let tooLong = false;

  for (const question of survey.questions) {
    const draft = drafts[question.id];
    switch (question.type) {
      case "rating":
        if (draft?.rating != null) {
          answers.push({
            questionId: question.id,
            rating: draft.rating,
            optionIndexes: [],
            text: null,
          });
        } else if (question.required) {
          missing.add(question.id);
        }
        break;
      case "single_choice":
        if (draft?.optionIndexes && draft.optionIndexes.length === 1) {
          answers.push({
            questionId: question.id,
            rating: null,
            optionIndexes: [...draft.optionIndexes],
            text: null,
          });
        } else if (question.required) {
          missing.add(question.id);
        }
        break;
      case "multiple_choice":
        if (draft?.optionIndexes && draft.optionIndexes.length > 0) {
          answers.push({
            questionId: question.id,
            rating: null,
            optionIndexes: [...draft.optionIndexes],
            text: null,
          });
        } else if (question.required) {
          missing.add(question.id);
        }
        break;
      case "text": {
        const trimmed = (draft?.text ?? "").trim();
        if (trimmed.length > question.maxLength) {
          tooLong = true;
        } else if (trimmed.length > 0) {
          answers.push({
            questionId: question.id,
            rating: null,
            optionIndexes: [],
            text: trimmed,
          });
        } else if (question.required) {
          missing.add(question.id);
        }
        break;
      }
    }
  }

  return { answers, missing, tooLong };
}

/**
 * Answer an open survey through the L2 outbox (NEX-316, D111): shows the anonymity notice first, checks required
 * questions before sending, leaves out unanswered optional questions, and never echoes or logs answers (G-6, V-7).
 */
export function SurveyAnswerForm({ survey }: { readonly survey: Survey }) {
  const t = useText();
  const prefix = useId();
  const answer = useAnswerSurvey();
  const [drafts, setDrafts] = useState<Record<string, AnswerDraft>>({});
  const [missingIds, setMissingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [error, setError] = useState<MessageKey | null>(null);
  const [outcome, setOutcome] = useState<"queued" | "sent" | null>(null);

  function updateDraft(questionId: string, next: AnswerDraft) {
    setDrafts((prev) => ({ ...prev, [questionId]: next }));
    if (missingIds.has(questionId)) {
      setMissingIds((prev) => {
        const copy = new Set(prev);
        copy.delete(questionId);
        return copy;
      });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (answer.isPending) return;
    const built = buildAnswers(survey, drafts);
    if (built.missing.size > 0) {
      setMissingIds(built.missing);
      setError("m44.answer.missingRequired");
      return;
    }
    if (built.tooLong) {
      setMissingIds(new Set());
      setError("m44.answer.invalid");
      return;
    }
    if (built.answers.length === 0) {
      setMissingIds(new Set());
      setError("m44.answer.empty");
      return;
    }
    const parsed = SurveyResponseInputSchema.safeParse({
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
      answers: built.answers,
    });
    if (!parsed.success) {
      setMissingIds(new Set());
      setError("m44.answer.invalid");
      return;
    }
    setError(null);
    setMissingIds(new Set());
    try {
      const result = await answer.mutateAsync({ surveyId: survey.id, input: parsed.data });
      setDrafts({});
      setOutcome(result.queued ? "queued" : "sent");
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : 0;
      setError(
        status === 409
          ? "m44.answer.conflict"
          : status === 403
            ? "m44.answer.forbidden"
            : status === 422
              ? "m44.answer.invalid"
              : "m44.answer.failed",
      );
    }
  }

  // Stay mounted after queueing so the outbox mutation replays when the device reconnects.
  if (outcome) {
    return (
      <p
        role="status"
        className="rounded-lg border border-border-default bg-bg-surface p-4 text-body text-text-primary"
      >
        {t(outcome === "queued" ? "m44.answer.queued" : "m44.answer.sent")}
      </p>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(e) => void submit(e)}
      aria-labelledby={`${prefix}-title`}
      className="space-y-4 rounded-lg border border-border-default bg-bg-surface p-4"
    >
      <div className="space-y-1">
        <h3 id={`${prefix}-title`} className="text-card-title font-semibold text-text-primary">
          {t("m44.answer.title")}
        </h3>
        <p className="text-body-sm font-medium text-text-primary">
          {t(`m44.anonymity.${survey.anonymity}`)}
        </p>
      </div>
      {survey.questions.map((question) => (
        <QuestionInput
          key={question.id}
          question={question}
          value={drafts[question.id] ?? EMPTY_DRAFT}
          missing={missingIds.has(question.id)}
          disabled={answer.isPending}
          onChange={(next) => updateDraft(question.id, next)}
        />
      ))}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      <Button type="submit" className="min-h-11" disabled={answer.isPending}>
        {answer.isPending ? t("m44.answer.sending") : t("m44.answer.submit")}
      </Button>
    </form>
  );
}
