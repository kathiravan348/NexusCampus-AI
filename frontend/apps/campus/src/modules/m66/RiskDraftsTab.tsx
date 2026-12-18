import { TripAiDecisionSchema, type TripAiDecision, type TripAiDraft } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useTripAiDrafts, useTrips } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { HazardList } from "./RiskAssessments";
import { RiskDraftDecisionActions } from "./RiskDraftActions";
import { card } from "./TripsTab";

const DECISION_TONE: Readonly<Record<TripAiDecision, "neutral" | "success" | "info" | "danger">> = {
  pending: "neutral",
  accepted: "success",
  edited: "info",
  rejected: "danger",
};

/**
 * AI risk assessment drafts (M66, `m66.trips.manage` only; read only — decisions come with NEX-591).
 * A trip must be picked before `/trip-ai-drafts` is requested.
 */
export function RiskDraftsTab() {
  const t = useText();
  const [tripId, setTripId] = useState("");
  const [decision, setDecision] = useState<TripAiDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const trips = useTrips();

  const tripOptions = [
    { value: "", label: t("m66.draft.chooseTrip") },
    ...(trips.data?.items ?? []).map((trip) => ({ value: trip.id, label: trip.title })),
  ];

  const decisionOptions = [
    { value: "", label: t("m66.filter.allDecisions") },
    ...TripAiDecisionSchema.options.map((value) => ({
      value,
      label: t(`m66.draft.decision.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m66.tab.riskDrafts")}</h2>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m66.filter.trip")}
            options={tripOptions}
            value={tripId}
            onChange={(event) => setTripId(event.target.value)}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m66.filter.decision")}
            options={decisionOptions}
            value={decision}
            onChange={(event) => setDecision(event.target.value as TripAiDecision | "")}
          />
        </div>
      </div>
      {tripId === "" ? (
        <EmptyState title={t("m66.draft.chooseTrip")} />
      ) : (
        <TripRiskDraftsList tripId={tripId} decision={decision} onNotice={setNotice} />
      )}
    </section>
  );
}

function TripRiskDraftsList({
  tripId,
  decision,
  onNotice,
}: {
  readonly tripId: string;
  readonly decision: TripAiDecision | "";
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const drafts = useTripAiDrafts({
    tripId,
    ...(decision === "" ? {} : { decision }),
  });

  const sorted = drafts.data
    ? [...drafts.data.items].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    : null;

  if (!sorted) return <TimeQueryState query={drafts} />;
  if (sorted.length === 0) return <EmptyState title={t("common.empty")} />;

  return (
    <ul aria-label={t("m66.tab.riskDrafts")} className="space-y-3">
      {sorted.map((draft) => (
        <RiskDraftCard key={draft.id} draft={draft} onNotice={onNotice} />
      ))}
    </ul>
  );
}

function RiskDraftCard({
  draft,
  onNotice,
}: {
  readonly draft: TripAiDraft;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t("m66.draft.aiLabel")}</Badge>
          <Badge tone={DECISION_TONE[draft.decision]}>
            {t(`m66.draft.decision.${camel(draft.decision)}`)}
          </Badge>
        </div>
        <span className="text-body-sm text-text-secondary">
          {formatDateTime(draft.createdAt, { locale: safeLocale, timeZone })}
        </span>
      </div>
      <div className="text-body-sm">
        <HazardList hazards={draft.hazards} />
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m66.draft.reasons")}</p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {draft.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {draft.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m66.draft.decidedAt", {
            time: formatDateTime(draft.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <RiskDraftDecisionActions draft={draft} onNotice={onNotice} />
    </li>
  );
}
