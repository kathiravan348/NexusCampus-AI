import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useAppraisalAiSuggestions,
  useStaffObservation,
  useStaffObservations,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { useM50ViewerProfile } from "./actionError";
import { AiSuggestionDecision } from "./AiSuggestionDecision";
import { ObservationActions, RecordObservation } from "./ObservationActions";

export function AppraisalSuggestions({
  observationId = null,
  reviewId = null,
}: {
  readonly observationId?: string | null;
  readonly reviewId?: string | null;
}) {
  const t = useText();
  const suggestions = useAppraisalAiSuggestions(observationId, reviewId);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  if (!suggestions.data || readFailed(suggestions)) return <TimeQueryState query={suggestions} />;
  if (suggestions.data.items.length === 0) return null;

  return (
    <div className="space-y-2">
      <div role="status" aria-live="polite" className="text-body-sm text-success-text">
        {notice && t(notice)}
      </div>
      <ul aria-label={t("m50.ai.label")} className="space-y-3">
        {suggestions.data.items.map((suggestion) => (
          <li key={suggestion.id} className="space-y-2 rounded-md border border-border-default p-3">
            <p className="text-body-sm font-semibold text-text-primary">{t("m50.ai.label")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold text-text-primary">
                {t(`m50.ai.kind.${camel(suggestion.kind)}`)}
              </h4>
              <Badge>{t(`m50.ai.decision.${camel(suggestion.decision)}`)}</Badge>
            </div>
            <p className="whitespace-pre-wrap break-words text-body-sm text-text-primary">
              {suggestion.text}
            </p>
            <p className="text-body-sm font-semibold text-text-primary">{t("m50.ai.reasons")}</p>
            <ul className="list-disc space-y-1 ps-5 text-body-sm text-text-secondary">
              {suggestion.reasons.map((reason, index) => (
                <li key={index} className="break-words">
                  {reason}
                </li>
              ))}
            </ul>
            <AiSuggestionDecision suggestion={suggestion} onNotice={setNotice} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ObservationsTab({
  manager,
  profileId,
}: {
  readonly manager: boolean;
  readonly profileId: string | null;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useM49StaffName();
  const viewerId = useM50ViewerProfile();
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const detailId = useId();
  const observations = useStaffObservations();
  const rows =
    observations.data?.items.filter(
      (row) => row.observedStaffProfileId === profileId && (manager || row.status !== "draft"),
    ) ?? [];
  const detail = useStaffObservation(
    rows.some((row) => row.id === selectedId) && !readFailed(observations) ? selectedId : null,
  );

  if (!observations.data || readFailed(observations))
    return <TimeQueryState query={observations} />;
  return (
    <div className="space-y-3">
      {manager && viewerId && profileId && viewerId !== profileId && (
        <RecordObservation key={profileId} profileId={profileId} onNotice={setNotice} />
      )}
      <div role="status" aria-live="polite" className="text-body-sm text-success-text">
        {notice && t(notice)}
      </div>
      {rows.length === 0 ? (
        <EmptyState title={t("m50.observations.empty")} />
      ) : (
        <ul aria-label={t("m50.tab.observations")} className="space-y-3">
          {rows.map((row, index) => {
            const expanded = selectedId === row.id;
            return (
              <li
                key={row.id}
                className="space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="break-words font-semibold text-text-primary">{row.focus}</h2>
                  <Badge>{t(`m50.observations.status.${camel(row.status)}`)}</Badge>
                </div>
                <p className="text-body-sm text-text-secondary">
                  {t("m50.observations.date", {
                    date: formatDateTime(row.observedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
                <p className="break-words text-body-sm text-text-secondary">
                  {t("m50.observations.observer", {
                    name: staffName(row.observerStaffProfileId, index),
                  })}
                </p>
                {row.ratings.length > 0 && (
                  <dl className="space-y-1 text-body-sm text-text-secondary">
                    {row.ratings.map((rating) => (
                      <div key={rating.criterion} className="flex flex-wrap gap-2">
                        <dt className="break-words">{rating.criterion}</dt>
                        <dd>{t("m50.details.rating", { rating: rating.score, total: 4 })}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                <Button
                  variant="secondary"
                  className="min-h-11"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelectedId(expanded ? null : row.id)}
                >
                  {t(expanded ? "m50.details.hide" : "m50.details.view")}
                </Button>
                <ObservationActions
                  observation={row}
                  manager={manager}
                  viewerId={viewerId}
                  onNotice={setNotice}
                />
                {expanded && (
                  <div id={detailId} className="space-y-2 border-t border-border-default pt-3">
                    <h3 className="text-body-sm font-semibold text-text-primary">
                      {t("m50.observations.details")}
                    </h3>
                    {!detail.data || readFailed(detail) ? (
                      <TimeQueryState query={detail} />
                    ) : (
                      <p className="whitespace-pre-wrap break-words text-body-sm text-text-primary">
                        {detail.data.comments ?? t("m50.details.noComments")}
                      </p>
                    )}
                    {manager && <AppraisalSuggestions observationId={row.id} />}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
