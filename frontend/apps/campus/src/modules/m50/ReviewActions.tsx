import {
  type AppraisalReview,
  ManagerReviewInputSchema,
  SelfReviewInputSchema,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useSignOffReview,
  useStaffEmployments,
  useSubmitManagerReview,
  useSubmitSelfReview,
} from "@nexus/services";
import { Button, Modal, Textarea } from "@nexus/ui-core";
import { useId, useRef, useState, type FormEvent } from "react";
import { readFailed } from "../m35/MasteryList";
import { textFieldError, useM50Action, type AppraisalNotice } from "./actionError";

interface ReviewActionsProps {
  readonly review: AppraisalReview;
  readonly cycleOpen: boolean;
  readonly manager: boolean;
  readonly directory: boolean;
  readonly viewerId: string | null;
  readonly onNotice: AppraisalNotice;
}

export function ReviewActions(props: ReviewActionsProps) {
  if (!props.viewerId) return null;
  if (props.manager && props.directory) return <DirectoryReviewActions {...props} />;
  return <ReviewControls {...props} own={!props.manager} />;
}

function DirectoryReviewActions(props: ReviewActionsProps) {
  const employments = useStaffEmployments();
  const own =
    !readFailed(employments) &&
    (employments.data?.items.some(
      (row) => row.id === props.review.staffEmploymentId && row.staffProfileId === props.viewerId,
    ) ??
      false);
  return <ReviewControls {...props} own={own} />;
}

function ReviewControls({
  review,
  cycleOpen,
  manager,
  viewerId,
  own,
  onNotice,
}: ReviewActionsProps & { readonly own: boolean }) {
  const t = useText();
  const action = useM50Action(onNotice);
  const feedback = action.online ? action.error : "m50.action.offline";
  const signOff = useSignOffReview();
  const [confirm, setConfirm] = useState(false);
  const fallback = useRef<HTMLDivElement>(null);
  const canSelfReview =
    own && cycleOpen && (review.status === "not_started" || review.status === "self_review");
  const canManagerReview =
    manager && review.reviewerStaffProfileId === viewerId && review.status === "manager_review";

  async function submitSignOff() {
    if (
      await action.run(
        () => signOff.mutateAsync({ appraisalReviewId: review.id }),
        "m50.reviewAction.signedOff",
      )
    ) {
      setConfirm(false);
      requestAnimationFrame(() => fallback.current?.closest("li")?.focus());
    }
  }

  return (
    <div ref={fallback}>
      {(canSelfReview || canManagerReview) && (
        <ReviewForm reviewId={review.id} manager={canManagerReview} onNotice={onNotice} />
      )}
      {own && review.status === "completed" && (
        <Modal
          title={t("m50.reviewAction.signOff")}
          description={t("m50.reviewAction.signOffConfirm")}
          open={confirm}
          onOpenChange={(open) => {
            setConfirm(open);
            action.setError(null);
          }}
          trigger={
            <Button variant="secondary" className="min-h-11" disabled={signOff.isPending}>
              {t("m50.reviewAction.signOff")}
            </Button>
          }
        >
          {feedback && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(feedback)}
            </p>
          )}
          <div className="flex flex-wrap gap-2 pt-3 sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={signOff.isPending}
              onClick={() => {
                setConfirm(false);
                action.setError(null);
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button
              className="min-h-11"
              disabled={!action.online || signOff.isPending}
              onClick={() => void submitSignOff()}
            >
              {t(signOff.isPending ? "m50.action.saving" : "m50.reviewAction.signOff")}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ReviewForm({
  reviewId,
  manager,
  onNotice,
}: {
  readonly reviewId: string;
  readonly manager: boolean;
  readonly onNotice: AppraisalNotice;
}) {
  const t = useText();
  const self = useSubmitSelfReview();
  const managerReview = useSubmitManagerReview();
  const action = useM50Action(onNotice);
  const [open, setOpen] = useState(false);
  const [commentsError, setCommentsError] = useState<MessageKey>();
  const [ratingError, setRatingError] = useState(false);
  const ratingLabelId = useId();
  const ratingErrorId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = manager ? managerReview.isPending : self.isPending;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const comments = String(fields.get("comments") ?? "").trim();
    const fieldError = textFieldError(comments, 4000);
    setCommentsError(fieldError);
    setRatingError(false);
    action.setError(null);
    if (fieldError) return;

    let saved: boolean;
    if (manager) {
      const input = ManagerReviewInputSchema.safeParse({
        comments,
        overallRating: Number(fields.get("rating")),
      });
      if (!input.success) {
        setRatingError(true);
        return;
      }
      saved = await action.run(
        () => managerReview.mutateAsync({ appraisalReviewId: reviewId, input: input.data }),
        "m50.reviewAction.managerSaved",
      );
    } else {
      const input = SelfReviewInputSchema.parse({ comments });
      saved = await action.run(
        () => self.mutateAsync({ appraisalReviewId: reviewId, input }),
        "m50.reviewAction.selfSaved",
      );
    }
    if (saved) {
      setOpen(false);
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
        disabled={pending}
        onClick={() => {
          setCommentsError(undefined);
          setRatingError(false);
          action.setError(null);
          setOpen(!open);
        }}
      >
        {t(manager ? "m50.reviewAction.writeManager" : "m50.reviewAction.writeSelf")}
      </Button>
      {!action.online && (
        <p className="text-body-sm text-text-secondary">{t("m50.action.offline")}</p>
      )}
      {open && (
        <form
          noValidate
          className="space-y-3 rounded-md border border-border-default p-3"
          onSubmit={(event) => void submit(event)}
        >
          <Textarea
            name="comments"
            label={t(manager ? "m50.reviews.managerComments" : "m50.reviews.selfComments")}
            required
            onChange={() => setCommentsError(undefined)}
            {...(commentsError ? { error: t(commentsError, { max: 4000 }) } : {})}
          />
          {manager && (
            <div
              role="radiogroup"
              aria-labelledby={ratingLabelId}
              aria-describedby={ratingError ? ratingErrorId : undefined}
            >
              <p id={ratingLabelId} className="text-body-sm font-semibold">
                {t("m50.reviewAction.overallRating")}
              </p>
              <div className="flex flex-wrap gap-x-3">
                {[1, 2, 3, 4, 5].map((score) => (
                  <label key={score} className="flex min-h-11 items-center gap-2">
                    <input
                      type="radio"
                      name="rating"
                      value={score}
                      required
                      onChange={() => setRatingError(false)}
                    />
                    {t("m50.details.rating", { rating: score, total: 5 })}
                  </label>
                ))}
              </div>
              {ratingError && (
                <p id={ratingErrorId} role="alert" className="text-body-sm text-danger-text">
                  {t("m50.reviewAction.ratingRequired")}
                </p>
              )}
            </div>
          )}
          {action.error && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(action.error)}
            </p>
          )}
          <Button type="submit" className="min-h-11" disabled={!action.online || pending}>
            {t(pending ? "m50.action.saving" : "m50.reviewAction.submit")}
          </Button>
        </form>
      )}
    </div>
  );
}
