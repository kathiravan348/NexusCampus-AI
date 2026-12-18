import {
  EmployerReviewInputSchema,
  EmployerReviewStageSchema,
  type EmployerReview,
  type EmployerReviewStage,
  type Internship,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddEmployerReview } from "@nexus/services";
import { Button, Input, Modal, Select, Textarea } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m68ErrorKey, serverFieldPaths, useM68Permission } from "./actionError";
import { DialogFooter, FormStatus } from "./InternshipStatusActions";
import { internshipLabel } from "./InternshipsTab";

interface RatingDraft {
  readonly criterion: string;
  readonly score: number;
}

interface EligibleOption {
  readonly internship: Internship;
  readonly stages: readonly EmployerReviewStage[];
}

const SCORES = [1, 2, 3, 4, 5] as const;

function EmployerReviewForm({
  eligible,
  onClose,
  onNotice,
}: {
  readonly eligible: readonly EligibleOption[];
  readonly onClose: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const addReview = useAddEmployerReview();

  const [internshipId, setInternshipId] = useState(eligible[0]?.internship.id ?? "");
  const chosen = eligible.find((e) => e.internship.id === internshipId) ?? eligible[0];
  const [stage, setStage] = useState<EmployerReviewStage>(chosen?.stages[0] ?? "mid");
  const effectiveStage = chosen?.stages.includes(stage) ? stage : (chosen?.stages[0] ?? "mid");

  const [ratings, setRatings] = useState<readonly RatingDraft[]>([{ criterion: "", score: 4 }]);
  const [recommendHire, setRecommendHire] = useState<"" | "yes" | "no">("");
  const [comments, setComments] = useState("");
  const [ratingsError, setRatingsError] = useState<MessageKey | null>(null);
  const [commentsError, setCommentsError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const internshipOptions = eligible.map((item) => ({
    value: item.internship.id,
    label: internshipLabel(item.internship),
  }));
  const stageOptions = (chosen?.stages ?? EmployerReviewStageSchema.options).map((value) => ({
    value,
    label: t(`m68.review.stage.${camel(value)}`),
  }));
  const scoreOptions = SCORES.map((s) => ({
    value: String(s),
    label: t("m68.review.scoreOfFive", { score: String(s) }),
  }));
  const recommendOptions = [
    { value: "", label: t("m68.review.recommendNotStated") },
    { value: "yes", label: t("m68.review.recommendYes") },
    { value: "no", label: t("m68.review.recommendNo") },
  ];

  function updateRating(index: number, patch: Partial<RatingDraft>) {
    setRatings((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));
    setRatingsError(null);
    setSubmitError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m68.action.offline");
    if (!chosen) return setSubmitError("m68.action.invalid");

    const cleaned = ratings.map((r) => ({ criterion: r.criterion.trim(), score: r.score }));
    if (
      cleaned.length < 1 ||
      cleaned.length > 8 ||
      cleaned.some((r) => !r.criterion || r.criterion.length > 60)
    ) {
      return (setRatingsError("m68.review.error.ratings"), setSubmitError(null));
    }
    const criteria = cleaned.map((r) => r.criterion);
    if (new Set(criteria).size !== criteria.length) {
      return (setRatingsError("m68.review.error.duplicateCriterion"), setSubmitError(null));
    }
    const trimmedComments = comments.trim();
    if (trimmedComments.length > 2000) {
      return (setCommentsError("m68.review.error.comments"), setSubmitError(null));
    }

    const parsed = EmployerReviewInputSchema.safeParse({
      stage: effectiveStage,
      ratings: cleaned,
      comments: trimmedComments || null,
      recommendHire: recommendHire === "yes" ? true : recommendHire === "no" ? false : null,
    });
    if (!parsed.success) return setSubmitError("m68.action.invalid");

    setRatingsError(null);
    setCommentsError(null);
    setSubmitError(null);
    try {
      await addReview.mutateAsync({ internshipId: chosen.internship.id, input: parsed.data });
      onClose();
      onNotice("m68.review.added");
    } catch (err) {
      const paths = serverFieldPaths(err);
      if (paths.has("ratings")) setRatingsError("m68.review.error.ratings");
      else if (paths.has("comments")) setCommentsError("m68.review.error.comments");
      else setSubmitError(m68ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
      <Select
        label={t("m68.review.field.internship")}
        options={internshipOptions}
        value={chosen?.internship.id ?? ""}
        className="min-h-11"
        onChange={(e) => {
          setInternshipId(e.target.value);
          setSubmitError(null);
        }}
      />
      <Select
        label={t("m68.review.field.stage")}
        options={stageOptions}
        value={effectiveStage}
        className="min-h-11"
        onChange={(e) => {
          setStage(e.target.value as EmployerReviewStage);
          setSubmitError(null);
        }}
      />
      <div className="space-y-2">
        <p className="text-body-sm font-medium text-text-primary">
          {t("m68.review.field.ratings")}
        </p>
        {ratings.map((row, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2">
            <div className="min-w-36 flex-1">
              <Input
                label={t("m68.review.field.criterion", { index: String(index + 1) })}
                value={row.criterion}
                required
                onChange={(e) => updateRating(index, { criterion: e.target.value })}
              />
            </div>
            <div className="w-28">
              <Select
                label={t("m68.review.field.score", { index: String(index + 1) })}
                options={scoreOptions}
                value={String(row.score)}
                className="min-h-11"
                onChange={(e) => updateRating(index, { score: Number(e.target.value) })}
              />
            </div>
            {ratings.length > 1 && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                onClick={() => setRatings((prev) => prev.filter((_, i) => i !== index))}
              >
                {t("m68.review.removeCriterion", { index: String(index + 1) })}
              </Button>
            )}
          </div>
        ))}
        {ratings.length < 8 && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            onClick={() => setRatings((prev) => [...prev, { criterion: "", score: 4 }])}
          >
            {t("m68.review.addCriterion")}
          </Button>
        )}
        {ratingsError && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(ratingsError)}
          </p>
        )}
      </div>
      <Select
        label={t("m68.review.field.recommendHire")}
        options={recommendOptions}
        value={recommendHire}
        className="min-h-11"
        onChange={(e) => setRecommendHire(e.target.value as "" | "yes" | "no")}
      />
      <Textarea
        label={t("m68.review.field.comments")}
        value={comments}
        error={commentsError ? t(commentsError) : undefined}
        onChange={(e) => {
          setComments(e.target.value);
          setCommentsError(null);
          setSubmitError(null);
        }}
      />
      <FormStatus online={online} error={submitError} />
      <DialogFooter
        busy={addReview.isPending}
        disabled={!online}
        cancelLabel={t("common.cancel")}
        submitLabel={addReview.isPending ? t("m68.action.saving") : t("m68.review.save")}
        onCancel={onClose}
      />
    </form>
  );
}

/**
 * Online-only mentor-entered employer review dialog (`m68.internship.manage` or `m68.logbook.approve`).
 * No portal-link control (D204). Never echoes ratings or comments in notices or logs (V-7).
 */
export function EmployerReviewDialog({
  internships,
  reviews,
  onNotice,
}: {
  readonly internships: readonly Internship[];
  readonly reviews: readonly EmployerReview[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM68Permission("m68.internship.manage");
  const canApprove = useM68Permission("m68.logbook.approve");
  const [open, setOpen] = useState(false);

  const eligible = useMemo<readonly EligibleOption[]>(() => {
    const byInternship = new Map<string, Set<EmployerReviewStage>>();
    for (const r of reviews) {
      const set = byInternship.get(r.internshipId) ?? new Set<EmployerReviewStage>();
      set.add(r.stage);
      byInternship.set(r.internshipId, set);
    }
    return internships
      .filter((i) => i.status === "active" || i.status === "completed")
      .map((internship) => {
        const existing = byInternship.get(internship.id);
        const stages = EmployerReviewStageSchema.options.filter((s) => !existing?.has(s));
        return { internship, stages };
      })
      .filter((item) => item.stages.length > 0);
  }, [internships, reviews]);

  if ((!canManage && !canApprove) || eligible.length === 0) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="primary" size="sm" className="min-h-11" disabled={!online}>
          {t("m68.review.enter")}
        </Button>
      }
      title={t("m68.review.enterTitle")}
      description={t("m68.review.mentorEntryNote")}
    >
      {open && (
        <EmployerReviewForm
          eligible={eligible}
          onClose={() => setOpen(false)}
          onNotice={onNotice}
        />
      )}
    </Modal>
  );
}
