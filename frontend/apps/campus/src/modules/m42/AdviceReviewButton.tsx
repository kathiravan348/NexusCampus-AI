import { useText } from "@nexus/i18n";
import { useReviewPathAdvice } from "@nexus/services";
import { CirculationActionButton } from "../m39/CirculationActionButton";

/**
 * Mark a draft AI path advice as reviewed (NEX-292): the human check on AI output (A-4). The confirm step says the
 * advice was made by AI; the server records who reviewed it and when. It never registers the learner.
 */
export function AdviceReviewButton({ adviceId }: { adviceId: string }) {
  const t = useText();
  const review = useReviewPathAdvice();
  return (
    <CirculationActionButton
      label={t("m42.advice.review")}
      confirm={t("m42.advice.reviewConfirm")}
      conflict="m42.advice.conflict"
      run={() => review.mutateAsync({ adviceId })}
    />
  );
}
