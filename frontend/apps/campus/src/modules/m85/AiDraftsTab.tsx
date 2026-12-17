import {
  EmergencyAiDecisionSchema,
  type EmergencyAiDecision,
  type EmergencyAiDraft,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useEmergencyAiDrafts } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { DraftDecision } from "./DraftDecision";
import { card } from "./EventsTab";

const DECISION_TONE: Readonly<
  Record<EmergencyAiDecision, "neutral" | "success" | "info" | "danger">
> = {
  pending: "neutral",
  accepted: "success",
  edited: "info",
  rejected: "danger",
};

/** AI drill checklists and broadcast drafts (M85, A-3…A-5). */
export function AiDraftsTab() {
  const t = useText();
  const [decision, setDecision] = useState<EmergencyAiDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const drafts = useEmergencyAiDrafts(decision === "" ? {} : { decision });

  const options = [
    { value: "", label: t("m85.filter.allDecisions") },
    ...EmergencyAiDecisionSchema.options.map((value) => ({
      value,
      label: t(`m85.draft.decision.${value}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m85.tab.drafts")}</h2>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m85.filter.decision")}
          options={options}
          value={decision}
          onChange={(event) => setDecision(event.target.value as EmergencyAiDecision | "")}
        />
      </div>
      {!drafts.data ? (
        <TimeQueryState query={drafts} />
      ) : drafts.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m85.tab.drafts")} className="space-y-2">
          {drafts.data.items.map((draft) => (
            <AiDraftCard key={draft.id} draft={draft} onNotice={setNotice} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AiDraftCard({
  draft,
  onNotice,
}: {
  readonly draft: EmergencyAiDraft;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="brand">{t("m85.draft.aiBadge")}</Badge>
        <Badge>{t(`m85.draft.kind.${camel(draft.kind)}`)}</Badge>
        <Badge tone={DECISION_TONE[draft.decision]}>
          {t(`m85.draft.decision.${draft.decision}`)}
        </Badge>
      </div>
      <p className="whitespace-pre-line">{draft.text}</p>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m85.draft.reasons")}</p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {draft.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {draft.decidedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m85.draft.decidedAt", {
            time: formatDateTime(draft.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <DraftDecision draft={draft} onNotice={onNotice} />
    </li>
  );
}
