import type { RiskAssessment, TripHazard } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { ApiRequestError, useRiskAssessments } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { AddRiskAssessmentDialog, ApproveRiskAssessmentButton } from "./RiskDialogs";

/** M66 risk assessments of an opened trip (NEX-529): requested only for managers and trip staff; 404 renders nothing. */
const RISK_LEVEL_KEY: Readonly<Record<number, MessageKey>> = {
  1: "m66.risk.level.veryLow",
  2: "m66.risk.level.low",
  3: "m66.risk.level.medium",
  4: "m66.risk.level.high",
  5: "m66.risk.level.veryHigh",
};

const RISK_LEVEL_TONE: Readonly<Record<number, "neutral" | "info" | "warning" | "danger">> = {
  1: "neutral",
  2: "info",
  3: "warning",
  4: "danger",
  5: "danger",
};

export function RiskAssessmentsSection({
  tripId,
  versionById,
  staffName,
  onNotice,
}: {
  readonly tripId: string;
  readonly versionById: ReadonlyMap<string, number>;
  readonly staffName: (id: string) => string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const risks = useRiskAssessments({ tripId });

  if (risks.error instanceof ApiRequestError && risks.error.status === 404) {
    return null;
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.risk.heading")}</h4>
        <AddRiskAssessmentDialog tripId={tripId} onNotice={onNotice} />
      </div>
      {!risks.data ? (
        <TimeQueryState query={risks} />
      ) : risks.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m66.risk.heading")} className="space-y-2">
          {risks.data.items.map((assessment) => (
            <RiskAssessmentCard
              key={assessment.id}
              assessment={assessment}
              version={versionById.get(assessment.tripVersionId)}
              staffName={staffName}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function RiskAssessmentCard({
  assessment,
  version,
  staffName,
  onNotice,
}: {
  readonly assessment: RiskAssessment;
  readonly version: number | undefined;
  readonly staffName: (id: string) => string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const approved = assessment.approvedByStaffProfileId !== null && assessment.approvedAt !== null;

  return (
    <li className="min-w-0 space-y-2 rounded-md border border-border-default p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {version !== undefined && (
            <Badge tone="neutral">{t("m66.trip.version", { version })}</Badge>
          )}
          <Badge tone={approved ? "success" : "warning"}>
            {t(approved ? "m66.risk.approved" : "m66.risk.notApproved")}
          </Badge>
          {approved && (
            <span className="text-text-secondary">
              {t("m66.risk.approvedBy", {
                name: staffName(assessment.approvedByStaffProfileId!),
                time: formatDateTime(assessment.approvedAt!, { locale: safeLocale, timeZone }),
              })}
            </span>
          )}
        </div>
        <ApproveRiskAssessmentButton assessment={assessment} onNotice={onNotice} />
      </div>
      <HazardList hazards={assessment.hazards} />
    </li>
  );
}

/** Hazards with likelihood and severity as worded badges (never colour alone) and controls. */
export function HazardList({ hazards }: { readonly hazards: readonly TripHazard[] }) {
  const t = useText();
  return (
    <ul aria-label={t("m66.risk.hazards")} className="space-y-1.5">
      {hazards.map((item, index) => (
        <li
          key={`${item.hazard}-${index}`}
          className="min-w-0 space-y-1 rounded-md border border-border-default p-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-text-primary">{item.hazard}</span>
            <Badge tone={RISK_LEVEL_TONE[item.likelihood] ?? "neutral"}>
              {t("m66.risk.likelihood", {
                level: t(RISK_LEVEL_KEY[item.likelihood] ?? "m66.risk.level.medium"),
              })}
            </Badge>
            <Badge tone={RISK_LEVEL_TONE[item.severity] ?? "neutral"}>
              {t("m66.risk.severity", {
                level: t(RISK_LEVEL_KEY[item.severity] ?? "m66.risk.level.medium"),
              })}
            </Badge>
          </div>
          <p className="text-text-secondary">{t("m66.risk.controls", { text: item.controls })}</p>
        </li>
      ))}
    </ul>
  );
}
