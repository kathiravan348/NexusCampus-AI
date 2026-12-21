import {
  MobilityChecklistDecisionSchema,
  type MobilityChecklist,
  type MobilityChecklistDecision,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useMobilityChecklists } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { ChecklistDecisionActions } from "./DecisionActions";
import { card, countryName } from "./LearnersTab";

const DECISION_TONE: Readonly<Record<MobilityChecklistDecision, "neutral" | "success" | "danger">> =
  {
    pending: "neutral",
    accepted: "success",
    dismissed: "danger",
  };

/**
 * AI mobility checklists (M69, `m69.international.read`; human decisions require `m69.international.manage`, D192 rule 7).
 * Every row carries "AI suggestion — a person decides".
 */
export function ChecklistsTab() {
  const t = useText();
  const online = useOnline();
  const [decision, setDecision] = useState<MobilityChecklistDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const checklists = useMobilityChecklists(decision === "" ? {} : { decision }, online);
  const staffName = useStaffName();

  const decisionOptions = [
    { value: "", label: t("m69.filter.allDecisions") },
    ...MobilityChecklistDecisionSchema.options.map((value) => ({
      value,
      label: t(`m69.checklist.decision.${camel(value)}`),
    })),
  ];

  const rows = online ? (checklists.data?.items ?? null) : null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m69.tab.checklists")}</h2>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m69.filter.decision")}
            options={decisionOptions}
            value={decision}
            onChange={(event) => setDecision(event.target.value as MobilityChecklistDecision | "")}
          />
        </div>
      </div>
      {!online ? (
        <EmptyState title={t("m69.checklist.offlineConnect")} />
      ) : !rows ? (
        <TimeQueryState query={checklists} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m69.checklist.empty")} />
      ) : (
        <ul aria-label={t("m69.tab.checklists")} className="space-y-3">
          {rows.map((checklist) => (
            <ChecklistCard
              key={checklist.id}
              checklist={checklist}
              deciderName={
                checklist.decidedByStaffProfileId !== null
                  ? staffName(checklist.decidedByStaffProfileId)
                  : null
              }
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ChecklistCard({
  checklist,
  deciderName,
  onNotice,
}: {
  readonly checklist: MobilityChecklist;
  readonly deciderName: string | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", checklist.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">{t("m69.checklist.aiLabel")}</Badge>
          <h3 className="font-semibold text-text-primary">{learnerName}</h3>
          <Badge tone={DECISION_TONE[checklist.decision]}>
            {t(`m69.checklist.decision.${camel(checklist.decision)}`)}
          </Badge>
        </div>
        <span className="text-body-sm text-text-secondary">
          {t("m69.checklist.destination", {
            country: countryName(checklist.destinationCountry, locale),
          })}
        </span>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m69.checklist.itemsLabel")}
        </p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-primary">
          {checklist.items.map((item) => (
            <li key={item.document}>
              <span className="font-medium">{item.document}</span> —{" "}
              <span className="text-text-secondary">{item.why}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m69.checklist.reasonsLabel")}
        </p>
        <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
          {checklist.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      <p className="text-body-sm text-text-secondary">
        {deciderName !== null && checklist.decidedAt !== null
          ? t("m69.common.decidedBy", {
              name: deciderName,
              time: formatDateTime(checklist.decidedAt, { locale: safeLocale, timeZone }),
            })
          : t("m69.common.notDecided")}
      </p>
      <ChecklistDecisionActions checklist={checklist} onNotice={onNotice} />
    </li>
  );
}
