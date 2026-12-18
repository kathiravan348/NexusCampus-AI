import {
  RouteSuggestionDecisionSchema,
  RouteSuggestionKindSchema,
  type RouteSuggestion,
  type RouteSuggestionDecision,
  type RouteSuggestionKind,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useRouteSuggestions, useTransportRoutes } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./RoutesTab";
import { SuggestionDecision } from "./SuggestionDecision";

const DECISION_TONE: Readonly<
  Record<RouteSuggestionDecision, "neutral" | "success" | "info" | "danger">
> = {
  pending: "neutral",
  accepted: "success",
  edited: "info",
  rejected: "danger",
};

/** AI route suggestions (M52, `m52.transport.manage` only; human decision required on pending rows). */
export function SuggestionsTab() {
  const t = useText();
  const [kind, setKind] = useState<RouteSuggestionKind | "">("");
  const [decision, setDecision] = useState<RouteSuggestionDecision | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const suggestions = useRouteSuggestions({
    ...(kind === "" ? {} : { kind }),
    ...(decision === "" ? {} : { decision }),
  });
  const routes = useTransportRoutes();

  const routeLabels = useMemo(
    () => new Map((routes.data?.items ?? []).map((row) => [row.id, `${row.code} — ${row.name}`])),
    [routes.data],
  );

  const kindOptions = [
    { value: "", label: t("m52.filter.allKinds") },
    ...RouteSuggestionKindSchema.options.map((value) => ({
      value,
      label: t(`m52.suggestion.kind.${camel(value)}`),
    })),
  ];

  const decisionOptions = [
    { value: "", label: t("m52.filter.allDecisions") },
    ...RouteSuggestionDecisionSchema.options.map((value) => ({
      value,
      label: t(`m52.suggestion.decision.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m52.tab.suggestions")}</h2>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m52.filter.kind")}
            options={kindOptions}
            value={kind}
            onChange={(event) => setKind(event.target.value as RouteSuggestionKind | "")}
          />
        </div>
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m52.filter.decision")}
            options={decisionOptions}
            value={decision}
            onChange={(event) => setDecision(event.target.value as RouteSuggestionDecision | "")}
          />
        </div>
      </div>
      {!suggestions.data ? (
        <TimeQueryState query={suggestions} />
      ) : suggestions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m52.tab.suggestions")} className="space-y-3">
          {suggestions.data.items.map((suggestion) => (
            <SuggestionCard
              key={suggestion.id}
              suggestion={suggestion}
              routeLabel={routeLabels.get(suggestion.routeId) ?? t("m52.route.unknown")}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function SuggestionCard({
  suggestion,
  routeLabel,
  onNotice,
}: {
  readonly suggestion: RouteSuggestion;
  readonly routeLabel: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap gap-2">
        <Badge tone="brand">{t("m52.suggestion.aiLabel")}</Badge>
        <Badge tone="neutral">{t(`m52.suggestion.kind.${camel(suggestion.kind)}`)}</Badge>
        <Badge tone={DECISION_TONE[suggestion.decision]}>
          {t(`m52.suggestion.decision.${camel(suggestion.decision)}`)}
        </Badge>
      </div>
      <h3 className="font-semibold text-text-primary">{routeLabel}</h3>
      <p className="text-body text-text-primary">{suggestion.summary}</p>
      <div className="space-y-1">
        <p className="text-body-sm font-medium text-text-secondary">
          {t("m52.suggestion.reasons")}
        </p>
        <ul className="list-disc ps-5 text-body-sm text-text-secondary">
          {suggestion.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
      {suggestion.decidedAt !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m52.suggestion.decidedAt", {
            time: formatDateTime(suggestion.decidedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <SuggestionDecision suggestion={suggestion} onNotice={onNotice} />
    </li>
  );
}
