import {
  EventPlanDecisionSchema,
  type EventPlanDecision,
  type EventPlanDraft,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useCampusEvents, useEventPlanDrafts } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./EventsTab";
import { PlanDecision } from "./PlanDecision";

const DECISION_TONE: Readonly<
  Record<EventPlanDecision, "neutral" | "success" | "info" | "danger">
> = {
  pending: "neutral",
  accepted: "success",
  edited: "info",
  rejected: "danger",
};

/** AI event plan drafts (M64, `m64.events.manage` only). */
export function PlanDraftsTab() {
  const t = useText();
  const online = useOnline();
  const [decision, setDecision] = useState<EventPlanDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const drafts = useEventPlanDrafts(decision === "" ? {} : { decision });
  const events = useCampusEvents();

  const eventTitles = useMemo(
    () => new Map((events.data?.items ?? []).map((e) => [e.id, e.title])),
    [events.data],
  );

  const decisionOptions = [
    { value: "", label: t("m64.filter.allDecisions") },
    ...EventPlanDecisionSchema.options.map((value) => ({
      value,
      label: t(`m64.draft.decision.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m64.tab.planDrafts")}</h2>
        {!online && (
          <span className="text-body-sm text-text-secondary">{t("m64.action.offline")}</span>
        )}
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="max-w-xs">
        <Select
          label={t("m64.filter.decision")}
          options={decisionOptions}
          value={decision}
          onChange={(event) => setDecision(event.target.value as EventPlanDecision | "")}
        />
      </div>
      {!drafts.data ? (
        <TimeQueryState query={drafts} />
      ) : drafts.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m64.tab.planDrafts")} className="space-y-3">
          {drafts.data.items.map((draft) => (
            <PlanDraftCard
              key={draft.id}
              draft={draft}
              eventTitle={
                draft.eventId === null
                  ? t("m64.draft.noEvent")
                  : (eventTitles.get(draft.eventId) ?? t("m64.event.unknown"))
              }
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function PlanDraftCard({
  draft,
  eventTitle,
  onNotice,
}: {
  readonly draft: EventPlanDraft;
  readonly eventTitle: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="brand">{t("m64.draft.aiLabel")}</Badge>
        <Badge tone={DECISION_TONE[draft.decision]}>
          {t(`m64.draft.decision.${camel(draft.decision)}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{eventTitle}</h3>
        <span className="text-body-sm text-text-secondary">
          {formatDateTime(draft.createdAt, { locale: safeLocale, timeZone })}
        </span>
      </div>
      <div className="space-y-2">
        {draft.sections.map((section) => (
          <div key={section.title} className="space-y-0.5 text-body-sm">
            <h4 className="font-medium text-text-primary">{section.title}</h4>
            <p className="text-text-secondary">{section.body}</p>
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">{t("m64.draft.reasons")}</p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {draft.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {draft.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m64.draft.decidedAt", {
            time: formatDateTime(draft.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <PlanDecision draft={draft} onNotice={onNotice} />
    </li>
  );
}
