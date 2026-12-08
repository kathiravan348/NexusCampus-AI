import { StaffObservationInputSchema, type StaffObservation } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useAcknowledgeObservation,
  useRecordObservation,
  useShareObservation,
} from "@nexus/services";
import { Button, Input, Select, Textarea } from "@nexus/ui-core";
import { useRef, useState, type FormEvent } from "react";
import { textFieldError, useM50Action, type AppraisalNotice } from "./actionError";

const scores = [1, 2, 3, 4];

export function RecordObservation({
  profileId,
  onNotice,
}: {
  readonly profileId: string;
  readonly onNotice: AppraisalNotice;
}) {
  const t = useText();
  const record = useRecordObservation();
  const action = useM50Action(onNotice);
  const [open, setOpen] = useState(false);
  const [ratingRows, setRatingRows] = useState<number[]>([]);
  const [focusError, setFocusError] = useState<MessageKey>();
  const [commentsError, setCommentsError] = useState<MessageKey>();
  const [dateError, setDateError] = useState(false);
  const [ratingError, setRatingError] = useState(false);
  const nextRow = useRef(0);
  const trigger = useRef<HTMLButtonElement>(null);

  function clearErrors() {
    action.setError(null);
    setFocusError(undefined);
    setCommentsError(undefined);
    setDateError(false);
    setRatingError(false);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (record.isPending) return;
    const fields = new FormData(event.currentTarget);
    const focus = String(fields.get("focus") ?? "").trim();
    const comments = String(fields.get("comments") ?? "").trim();
    const observedAt = new Date(String(fields.get("observedAt") ?? ""));
    const ratings = ratingRows.map((id) => ({
      criterion: String(fields.get(`criterion-${id}`) ?? "").trim(),
      score: Number(fields.get(`score-${id}`)),
    }));

    clearErrors();
    const invalidFocus = textFieldError(focus, 200);
    const invalidDate = Number.isNaN(observedAt.getTime());
    setFocusError(invalidFocus);
    setDateError(invalidDate);
    if (comments.length > 4000) setCommentsError("m50.action.tooLong");
    if (invalidFocus || invalidDate || comments.length > 4000) return;

    const input = StaffObservationInputSchema.safeParse({
      observedStaffProfileId: profileId,
      classGroupId: null,
      observedAt: observedAt.toISOString(),
      focus,
      ratings,
      comments: comments || null,
    });
    if (!input.success) {
      if (input.error.issues.some((issue) => issue.path[0] === "ratings")) {
        setRatingError(true);
      } else {
        action.setError("m50.action.invalid");
      }
      return;
    }
    if (await action.run(() => record.mutateAsync(input.data), "m50.observationAction.recorded")) {
      setOpen(false);
      setRatingRows([]);
      trigger.current?.focus();
    }
  }

  return (
    <div className="space-y-2">
      <Button
        ref={trigger}
        variant="secondary"
        className="min-h-11"
        aria-expanded={open}
        disabled={record.isPending}
        onClick={() => {
          clearErrors();
          setRatingRows([]);
          setOpen(!open);
        }}
      >
        {t("m50.observationAction.record")}
      </Button>
      {!action.online && (
        <p className="text-body-sm text-text-secondary">{t("m50.action.offline")}</p>
      )}
      {open && (
        <form
          noValidate
          className="space-y-3 rounded-lg border border-border-default p-4"
          onSubmit={(event) => void submit(event)}
        >
          <Input
            name="observedAt"
            type="datetime-local"
            required
            className="min-h-11"
            label={t("m50.observationAction.observedAt")}
            onChange={() => setDateError(false)}
            {...(dateError ? { error: t("m50.observationAction.dateRequired") } : {})}
          />
          <Input
            name="focus"
            label={t("m50.observationAction.focus")}
            required
            className="min-h-11"
            onChange={() => setFocusError(undefined)}
            {...(focusError ? { error: t(focusError, { max: 200 }) } : {})}
          />
          {ratingRows.map((id, index) => (
            <fieldset key={id} className="space-y-2 rounded-md border border-border-default p-3">
              <legend className="px-1 text-body-sm font-semibold">
                {t("m50.observationAction.ratingRow", { number: index + 1 })}
              </legend>
              <Input
                name={`criterion-${id}`}
                label={t("m50.observationAction.criterion")}
                className="min-h-11"
                required
                onChange={() => setRatingError(false)}
              />
              <Select
                name={`score-${id}`}
                label={t("m50.observationAction.score")}
                className="min-h-11"
                required
                onChange={() => setRatingError(false)}
                options={[
                  { value: "", label: t("m50.observationAction.pickScore") },
                  ...scores.map((score) => ({
                    value: String(score),
                    label: t("m50.details.rating", { rating: score, total: 4 }),
                  })),
                ]}
              />
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                onClick={() => {
                  setRatingError(false);
                  setRatingRows(ratingRows.filter((row) => row !== id));
                }}
              >
                {t("m50.observationAction.removeRating")}
              </Button>
            </fieldset>
          ))}
          {ratingError && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t("m50.observationAction.invalidRatings")}
            </p>
          )}
          <Button
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={ratingRows.length >= 20}
            onClick={() => {
              const id = nextRow.current++;
              setRatingRows([...ratingRows, id]);
            }}
          >
            {t("m50.observationAction.addRating")}
          </Button>
          <Textarea
            name="comments"
            label={t("m50.observationAction.comments")}
            onChange={() => setCommentsError(undefined)}
            {...(commentsError ? { error: t(commentsError, { max: 4000 }) } : {})}
          />
          {action.error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(action.error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!action.online || record.isPending}>
            {t(record.isPending ? "m50.action.saving" : "common.save")}
          </Button>
        </form>
      )}
    </div>
  );
}

export function ObservationActions({
  observation,
  manager,
  viewerId,
  onNotice,
}: {
  readonly observation: StaffObservation;
  readonly manager: boolean;
  readonly viewerId: string | null;
  readonly onNotice: AppraisalNotice;
}) {
  const t = useText();
  const share = useShareObservation();
  const acknowledge = useAcknowledgeObservation();
  const action = useM50Action(onNotice);
  const feedback = action.online ? action.error : "m50.action.offline";
  const canShare =
    manager && observation.status === "draft" && observation.observerStaffProfileId === viewerId;
  const canAcknowledge =
    observation.status === "shared" && observation.observedStaffProfileId === viewerId;
  if (!canShare && !canAcknowledge) return null;

  const write = canShare ? share : acknowledge;
  const label = canShare ? "m50.observationAction.share" : "m50.observationAction.acknowledge";
  const success = canShare ? "m50.observationAction.shared" : "m50.observationAction.acknowledged";

  return (
    <div className="space-y-2">
      <Button
        variant="secondary"
        className="min-h-11"
        disabled={!action.online || write.isPending}
        onClick={() =>
          void action.run(() => write.mutateAsync({ observationId: observation.id }), success)
        }
      >
        {t(write.isPending ? "m50.action.saving" : label)}
      </Button>
      {feedback && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(feedback)}
        </p>
      )}
    </div>
  );
}
