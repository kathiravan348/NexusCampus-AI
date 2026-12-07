import {
  InterviewRecommendationSchema,
  InterviewStatusSchema,
  type InterviewRecommendation,
  type InterviewStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useRecordInterviewOutcome } from "@nexus/services";
import { Button, Modal, Select } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m47ErrorKey, useM47Permission } from "./actionError";

export const INTERVIEW_TONE = {
  scheduled: "info",
  done: "success",
  cancelled: "neutral",
  no_show: "warning",
} as const;

type OutcomeStatus = Exclude<InterviewStatus, "scheduled">;
const OUTCOME_STATUSES = InterviewStatusSchema.exclude(["scheduled"]).options;

function OutcomeForm({
  interviewId,
  onClose,
  onSuccess,
}: {
  readonly interviewId: string;
  readonly onClose: () => void;
  readonly onSuccess: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const recordOutcome = useRecordInterviewOutcome();
  const [status, setStatus] = useState<OutcomeStatus>("done");
  const [recommendation, setRecommendation] = useState<InterviewRecommendation | "">("");
  const [fieldError, setFieldError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const statusOptions = OUTCOME_STATUSES.map((value) => ({
    value,
    label: t(`m47.interviewStatus.${camel(value)}`),
  }));

  const recommendationOptions = InterviewRecommendationSchema.options.map((value) => ({
    value,
    label: t(`m47.recommendation.${value}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) {
      setSubmitError("m47.action.offline");
      return;
    }
    if (status === "done" && recommendation === "") {
      setFieldError("m47.interview.recommendationRequired");
      return;
    }
    setFieldError(null);
    setSubmitError(null);
    try {
      await recordOutcome.mutateAsync({
        interviewId,
        input: {
          status,
          scores: [],
          recommendation: status === "done" ? (recommendation as InterviewRecommendation) : null,
        },
      });
      onClose();
      onSuccess();
    } catch (err) {
      setSubmitError(m47ErrorKey(err, "m47.interview.conflict"));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <Select
        label={t("m47.interview.outcomeStatus")}
        options={statusOptions}
        value={status}
        required
        onChange={(event) => {
          const next = event.target.value as OutcomeStatus;
          setStatus(next);
          if (next !== "done") {
            setRecommendation("");
            setFieldError(null);
          }
          setSubmitError(null);
        }}
      />
      {status === "done" && (
        <Select
          label={t("m47.interview.recommendationField")}
          placeholder={t("m47.interview.recommendationPlaceholder")}
          options={recommendationOptions}
          value={recommendation}
          required
          onChange={(event) => {
            setRecommendation(event.target.value as InterviewRecommendation | "");
            setFieldError(null);
            setSubmitError(null);
          }}
          {...(fieldError ? { error: t(fieldError) } : {})}
        />
      )}
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={recordOutcome.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || recordOutcome.isPending}
        >
          {recordOutcome.isPending ? t("m47.action.saving") : t("m47.interview.outcomeSubmit")}
        </Button>
      </div>
    </form>
  );
}

export interface InterviewOutcomeDialogProps {
  readonly interviewId: string;
  readonly status: InterviewStatus;
  readonly onNotice: (key: MessageKey) => void;
}

/**
 * Online-only dialog to record the outcome of a scheduled interview (done, cancelled or no-show;
 * recommendation required only for done; sends `scores: []`). Hidden for non-scheduled interviews
 * or without `m47.recruitment.manage` (D163).
 */
export function InterviewOutcomeDialog({
  interviewId,
  status,
  onNotice,
}: InterviewOutcomeDialogProps) {
  const t = useText();
  const online = useOnline();
  const canManage = useM47Permission("m47.recruitment.manage");
  const [open, setOpen] = useState(false);

  if (!canManage || status !== "scheduled") return null;

  return (
    <div className="space-y-2 pt-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="secondary" className="min-h-11" disabled={!online}>
            {t("m47.interview.recordOutcome")}
          </Button>
        }
        title={t("m47.interview.outcomeTitle")}
        description={t("m47.interview.outcomeDescription")}
      >
        {open && (
          <OutcomeForm
            interviewId={interviewId}
            onClose={() => setOpen(false)}
            onSuccess={() => onNotice("m47.interview.recorded")}
          />
        )}
      </Modal>
      {!online && <p className="text-body-sm text-text-secondary">{t("m47.action.offline")}</p>}
    </div>
  );
}
