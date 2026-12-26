import type { LinkedTripOccasionKind, Trip, TripOccasionKind } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  useApplyTripOccasionSync,
  useEntitlements,
  useMe,
  useTripOccasionSync,
} from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey } from "./actionError";

const LINKED_KINDS = new Set<TripOccasionKind>(["event", "match", "exam"]);

export const OCCASION_SOURCE_META: Record<
  LinkedTripOccasionKind,
  { readonly moduleId: string; readonly permission: string }
> = {
  event: { moduleId: "M64", permission: "m64.events.read" },
  match: { moduleId: "M65", permission: "m65.sports.read" },
  exam: { moduleId: "M21", permission: "m21.exams.read" },
};

export function isLinkedOccasion(kind: TripOccasionKind): kind is LinkedTripOccasionKind {
  return LINKED_KINDS.has(kind);
}

/**
 * Button shown on M64 events, M65 away/neutral matches, and M21 exams when both M66 and the
 * source module are enabled and the viewer holds `m66.trips.manage` + the source read right.
 */
export function PlanJourneyLink({
  kind,
  sourceId,
  disabled = false,
}: {
  readonly kind: LinkedTripOccasionKind;
  readonly sourceId: string;
  readonly disabled?: boolean;
}) {
  const t = useText();
  const navigate = useNavigate();
  const online = useOnline();
  const entitlements = useEntitlements();
  const me = useMe();

  const enabled = useMemo(
    () => new Set((entitlements.data?.items ?? []).filter((e) => e.enabled).map((e) => e.moduleId)),
    [entitlements.data],
  );
  const perms = useMemo(() => new Set<string>(me.data?.permissions ?? []), [me.data]);
  const meta = OCCASION_SOURCE_META[kind];
  if (
    !enabled.has("M66") ||
    !enabled.has(meta.moduleId) ||
    !perms.has("m66.trips.manage") ||
    !perms.has(meta.permission)
  ) {
    return null;
  }

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="min-h-11"
      disabled={disabled || !online}
      onClick={() =>
        void navigate(`/campus/trips?occasion=${kind}&sourceId=${encodeURIComponent(sourceId)}`)
      }
    >
      {t("m66.occasion.planJourney")}
    </Button>
  );
}

/** Shows occasion badge, source cancelled warning and learner diff inside `TripDetail` (NEX-836). */
export function OccasionSyncCard({
  trip,
  onNotice,
}: {
  readonly trip: Trip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const kind: TripOccasionKind = trip.occasionKind ?? "trip";
  const linked = isLinkedOccasion(kind) && Boolean(trip.sourceRefId);
  const sync = useTripOccasionSync(trip.id, linked);
  const apply = useApplyTripOccasionSync(trip.id);
  const [error, setError] = useState<MessageKey | null>(null);

  if (kind === "trip" && !linked) return null;

  async function handleApply() {
    setError(null);
    try {
      await apply.mutateAsync();
      onNotice("m66.occasion.syncApplied");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <section
      aria-label={t("m66.occasion.heading")}
      className="space-y-2 rounded-md border border-border-default p-3 text-body-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.occasion.heading")}</h4>
        <Badge tone="info">{t(`m66.occasion.kind.${camel(kind)}` as MessageKey)}</Badge>
        {sync.data?.sourceTitle && (
          <span className="text-text-secondary">{sync.data.sourceTitle}</span>
        )}
      </div>

      {sync.data?.sourceCancelled && (
        <p role="alert" className="text-danger-text">
          {t("m66.occasion.sourceCancelledWarning")}
        </p>
      )}

      {sync.data &&
        (sync.data.addedLearners.length > 0 || sync.data.removedLearners.length > 0) && (
          <div className="space-y-1">
            {sync.data.addedLearners.length > 0 && (
              <p className="text-text-primary">
                {t("m66.occasion.addedLearners", {
                  names: sync.data.addedLearners.map((l) => l.name).join(", "),
                })}
              </p>
            )}
            {sync.data.removedLearners.length > 0 && (
              <p className="text-text-secondary">
                {t("m66.occasion.removedLearners", {
                  names: sync.data.removedLearners.map((l) => l.name).join(", "),
                })}
              </p>
            )}
            {sync.data.canApply && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="min-h-11"
                disabled={!online || apply.isPending}
                onClick={() => void handleApply()}
              >
                {t("m66.occasion.applySync")}
              </Button>
            )}
          </div>
        )}
      {error && (
        <p role="alert" className="text-danger-text">
          {t(error)}
        </p>
      )}
    </section>
  );
}
