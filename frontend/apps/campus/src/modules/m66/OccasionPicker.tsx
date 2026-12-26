import {
  TripOccasionKindSchema,
  type LinkedTripOccasionKind,
  type TripOccasionKind,
  type TripOccasionPrefill,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useCampusEvents,
  useEntitlements,
  useExams,
  useMe,
  useSportFixtures,
  useTripOccasionPrefill,
} from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useEffect, useMemo, useRef } from "react";
import { camel } from "../m38/SupportPlanList";
import { isLinkedOccasion, OCCASION_SOURCE_META } from "./OccasionSync";

export { isLinkedOccasion, OccasionSyncCard, PlanJourneyLink } from "./OccasionSync";

function EventSourceSelect({
  sourceRefId,
  onChange,
  error,
}: {
  readonly sourceRefId: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
}) {
  const t = useText();
  const events = useCampusEvents({});
  const options = (events.data?.items ?? []).map((e) => ({ value: e.id, label: e.title }));
  return (
    <Select
      label={t("m66.occasion.field.source")}
      options={[{ value: "", label: t("m66.occasion.pickSource") }, ...options]}
      value={sourceRefId}
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
      {...(error ? { error } : {})}
    />
  );
}

function MatchSourceSelect({
  sourceRefId,
  onChange,
  error,
}: {
  readonly sourceRefId: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
}) {
  const t = useText();
  const fixtures = useSportFixtures({});
  const options = (fixtures.data?.items ?? [])
    .filter((f) => f.homeAway === "away" || f.homeAway === "neutral")
    .map((f) => ({ value: f.id, label: `${f.opponentName} (${f.venue})` }));
  return (
    <Select
      label={t("m66.occasion.field.source")}
      options={[{ value: "", label: t("m66.occasion.pickSource") }, ...options]}
      value={sourceRefId}
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
      {...(error ? { error } : {})}
    />
  );
}

function ExamSourceSelect({
  sourceRefId,
  onChange,
  error,
}: {
  readonly sourceRefId: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
}) {
  const t = useText();
  const exams = useExams(true);
  const options = (exams.data?.items ?? []).map((e) => ({ value: e.id, label: e.name }));
  return (
    <Select
      label={t("m66.occasion.field.source")}
      options={[{ value: "", label: t("m66.occasion.pickSource") }, ...options]}
      value={sourceRefId}
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
      {...(error ? { error } : {})}
    />
  );
}

function SourceSelect({
  kind,
  sourceRefId,
  onChange,
  error,
}: {
  readonly kind: LinkedTripOccasionKind;
  readonly sourceRefId: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
}) {
  const props = { sourceRefId, onChange, ...(error ? { error } : {}) };
  if (kind === "event") return <EventSourceSelect {...props} />;
  if (kind === "match") return <MatchSourceSelect {...props} />;
  return <ExamSourceSelect {...props} />;
}

/** Occasion and optional source selector inside the trip create/edit form (NEX-836). */
export function OccasionPicker({
  occasionKind,
  sourceRefId,
  savedLink = "",
  onOccasionChange,
  onSourceChange,
  onApplyPrefill,
  error,
}: {
  readonly occasionKind: TripOccasionKind;
  readonly sourceRefId: string;
  /** `kind:source` of a saved trip: opening Edit must not overwrite it with the source's details. */
  readonly savedLink?: string;
  readonly onOccasionChange: (kind: TripOccasionKind) => void;
  readonly onSourceChange: (sourceId: string) => void;
  readonly onApplyPrefill: (prefill: TripOccasionPrefill) => void;
  readonly error?: string;
}) {
  const t = useText();
  const entitlements = useEntitlements();
  const me = useMe();
  const enabled = useMemo(
    () => new Set((entitlements.data?.items ?? []).filter((e) => e.enabled).map((e) => e.moduleId)),
    [entitlements.data],
  );
  const perms = useMemo(() => new Set<string>(me.data?.permissions ?? []), [me.data]);

  const canUseKind = (k: TripOccasionKind) => {
    if (!isLinkedOccasion(k)) return true;
    const meta = OCCASION_SOURCE_META[k];
    return enabled.has(meta.moduleId) && perms.has(meta.permission);
  };

  const kindOptions = TripOccasionKindSchema.options
    .filter((k) => canUseKind(k) || k === occasionKind)
    .map((k) => ({ value: k, label: t(`m66.occasion.kind.${camel(k)}` as MessageKey) }));

  const linkedKind = isLinkedOccasion(occasionKind) ? occasionKind : null;
  const prefill = useTripOccasionPrefill(
    linkedKind,
    sourceRefId || null,
    Boolean(linkedKind && sourceRefId),
  );
  const lastApplied = useRef<string>(savedLink);

  useEffect(() => {
    if (!prefill.data) return;
    const sig = `${prefill.data.occasionKind}:${prefill.data.sourceRefId}`;
    if (lastApplied.current !== sig) {
      lastApplied.current = sig;
      onApplyPrefill(prefill.data);
    }
  }, [prefill.data, onApplyPrefill]);

  return (
    <div className="space-y-2 rounded-md border border-border-default p-3">
      <Select
        label={t("m66.occasion.field.kind")}
        options={kindOptions}
        value={occasionKind}
        className="min-h-11"
        onChange={(e) => {
          const next = e.target.value as TripOccasionKind;
          lastApplied.current = "";
          onOccasionChange(next);
          if (!isLinkedOccasion(next)) onSourceChange("");
        }}
      />
      {linkedKind && canUseKind(linkedKind) && (
        <div className="space-y-2">
          <SourceSelect
            kind={linkedKind}
            sourceRefId={sourceRefId}
            onChange={(val) => {
              lastApplied.current = "";
              onSourceChange(val);
            }}
            {...(error ? { error } : {})}
          />
          {prefill.isFetching && (
            <p role="status" className="text-body-sm text-text-secondary">
              {t("common.loading")}
            </p>
          )}
          {prefill.isError && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t("m66.occasion.prefillFailed")}
            </p>
          )}
          {prefill.data && (
            <div className="space-y-1 text-body-sm">
              {prefill.data.sourceCancelled && (
                <p role="alert" className="text-danger-text">
                  {t("m66.occasion.sourceCancelledWarning")}
                </p>
              )}
              <p className="text-text-secondary">{t("m66.occasion.consentNote")}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
