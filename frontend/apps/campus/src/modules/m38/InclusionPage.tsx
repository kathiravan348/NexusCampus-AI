import { useText } from "@nexus/i18n";
import { useMe, useSupportPlans } from "@nexus/services";
import { Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { LastSynced } from "../../app/LastSynced";
import { LoadState, readFailed } from "../m35/MasteryList";
import { SupportPlanList, usePlanLearnerName } from "./SupportPlanList";
import { SupportPlanView } from "./SupportPlanView";

/** Inclusion support (M38, L1): plans the viewer may see; the chosen plan stays in component state. */
export function InclusionPage() {
  const t = useText();
  const me = useMe();
  const plans = useSupportPlans();
  const name = usePlanLearnerName((plans.data?.items ?? []).map((row) => row.learnerId));
  const [planId, setPlanId] = useState<string | null>(null);

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const viewer = me.data;
  const today = new Date().toISOString().slice(0, 10);
  const activeStaff = viewer.roleProfiles.some(
    (p) =>
      p.tenantId === viewer.user.tenantId &&
      p.kind === "staff" &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (!p.effectiveTo || p.effectiveTo >= today),
  );
  const items = plans.data?.items ?? [];
  const index = items.findIndex((p) => p.id === planId);
  const plan = items[index];

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m38.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m38.page.intro")}</p>
        <LastSynced updatedAt={plans.dataUpdatedAt} />
      </header>
      {readFailed(plans) ? (
        <EmptyState
          tone="error"
          title={t("m38.page.error")}
          action={<Button onClick={() => void plans.refetch()}>{t("common.retry")}</Button>}
        />
      ) : !plans.data ? (
        <p role="status">{t("common.loading")}</p>
      ) : plan ? (
        <>
          <Button variant="secondary" className="min-h-11" onClick={() => setPlanId(null)}>
            {t("m38.page.back")}
          </Button>
          <SupportPlanView
            key={plan.id}
            plan={plan}
            learnerName={name(plan.learnerId, index)}
            canRecord={activeStaff}
          />
        </>
      ) : (
        <SupportPlanList plans={items} onOpen={setPlanId} />
      )}
    </div>
  );
}

export default InclusionPage;
