import { RiskLevelSchema, type RiskLevel, type RiskScore } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMe } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useState } from "react";
import { LoadState, readFailed } from "../m35/MasteryList";
import { usePlanLearnerName } from "../m38/SupportPlanList";
import { InterventionForm } from "./InterventionForm";
import { InterventionList } from "./InterventionList";
import { RiskReviewPanel } from "./RiskReviewPanel";
import { RiskScoreList } from "./RiskScoreList";

/** Early warning (M46, L0): AI risk scores with reasons; a person reviews each one and plans interventions. */
export function EarlyWarningPage() {
  const t = useText();
  const me = useMe();
  const [level, setLevel] = useState<RiskLevel | null>(null);
  const [score, setScore] = useState<RiskScore | null>(null);
  const name = usePlanLearnerName([score?.learnerId]);

  if (!me.data || readFailed(me)) return <LoadState {...(me.isError && { retry: me.refetch })} />;
  const viewer = me.data;
  const today = new Date().toISOString().slice(0, 10);
  const staff = viewer.roleProfiles.find(
    (p) =>
      p.tenantId === viewer.user.tenantId &&
      p.kind === "staff" &&
      p.status === "active" &&
      p.effectiveFrom <= today &&
      (!p.effectiveTo || p.effectiveTo >= today),
  );
  const manage = viewer.permissions.includes("m46.intervention.manage");

  return (
    <div className="min-w-0 space-y-4">
      <header>
        <h1 className="text-page-title font-semibold text-text-primary">{t("m46.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m46.page.intro")}</p>
      </header>
      {score ? (
        <>
          <Button variant="secondary" className="min-h-11" onClick={() => setScore(null)}>
            {t("m46.page.back")}
          </Button>
          <h2 className="text-section-title font-semibold text-text-primary">
            {name(score.learnerId, 0)}
          </h2>
          <RiskReviewPanel key={score.id} scoreId={score.id} canReview={staff !== undefined} />
          <InterventionList learnerId={score.learnerId} manage={manage && staff !== undefined} />
          {manage && staff && (
            <InterventionForm
              learnerId={score.learnerId}
              riskScoreId={score.id}
              staffProfileId={staff.id}
            />
          )}
        </>
      ) : (
        <>
          <Select
            label={t("m46.page.level")}
            value={level ?? ""}
            options={[
              { value: "", label: t("m46.page.allLevels") },
              ...RiskLevelSchema.options.map((value) => ({
                value,
                label: t(`m46.level.${value}`),
              })),
            ]}
            onChange={(e) => {
              const parsed = RiskLevelSchema.safeParse(e.target.value);
              setLevel(parsed.success ? parsed.data : null);
            }}
          />
          <RiskScoreList level={level} onOpen={setScore} />
        </>
      )}
    </div>
  );
}

export default EarlyWarningPage;
