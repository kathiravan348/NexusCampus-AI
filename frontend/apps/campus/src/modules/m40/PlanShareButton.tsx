import { useText } from "@nexus/i18n";
import { useShareWeakTopicPlan } from "@nexus/services";
import { CirculationActionButton } from "../m39/CirculationActionButton";

/**
 * Share a draft AI weak-topic plan with the learner (NEX-308): the human action that releases AI output (A-4). The
 * confirm step says the plan is AI-made; the server records who shared it.
 */
export function PlanShareButton({ planId }: { planId: string }) {
  const t = useText();
  const share = useShareWeakTopicPlan();
  return (
    <CirculationActionButton
      label={t("m40.plan.share")}
      confirm={t("m40.plan.shareConfirm")}
      conflict="m40.plan.conflict"
      run={() => share.mutateAsync({ planId })}
    />
  );
}
