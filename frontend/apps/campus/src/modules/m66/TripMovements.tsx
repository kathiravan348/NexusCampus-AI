import type { Trip } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useTripJourney, useTripMovements, useUpdateMissingSetting } from "@nexus/services";
import { Badge, Button, EmptyState, Input } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { m66ErrorKey } from "./actionError";
import { MissingLearner } from "./MissingLearner";
import { MovementDialog } from "./MovementDialog";

/**
 * M66 joining, leaving and missing-learner section (NEX-834): append-only movements list,
 * per-trip missing timer setting (5–120 minutes), movement recorder and missing-learner response.
 */
export function TripMovements({
  trip,
  onNotice,
}: {
  readonly trip: Trip;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const journey = useTripJourney(trip.id);
  const movements = useTripMovements(trip.id);
  const updateSetting = useUpdateMissingSetting(trip.id);
  const [minutes, setMinutes] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);

  if (!movements.data) return <TimeQueryState query={movements} />;
  if (!journey.data) return <TimeQueryState query={journey} />;

  const view = movements.data;
  const jView = {
    ...journey.data,
    checkpoints: journey.data.checkpoints.filter((cp) => !cp.kind.endsWith("_check")),
  };
  const displayMinutes = minutes === "" ? String(view.missingAlertMinutes) : minutes;

  async function saveTimer(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(displayMinutes);
    if (!Number.isInteger(parsed) || parsed < 5 || parsed > 120) {
      setError("m66.missing.timerInvalid");
      return;
    }
    setError(null);
    try {
      await updateSetting.mutateAsync({ missingAlertMinutes: parsed });
      setMinutes("");
      onNotice("m66.missing.timerSaved");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <section aria-label={t("m66.movements.heading")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium text-text-primary">{t("m66.movements.heading")}</h4>
        <MovementDialog journey={jView} movements={view} onNotice={onNotice} />
      </div>

      {view.canManage && trip.status !== "completed" && trip.status !== "cancelled" && (
        <form onSubmit={(e) => void saveTimer(e)} className="flex flex-wrap items-end gap-2">
          <div className="w-48">
            <Input
              type="number"
              min={5}
              max={120}
              label={t("m66.missing.timerLabel")}
              value={displayMinutes}
              onChange={(e) => setMinutes(e.target.value)}
            />
          </div>
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={!online || updateSetting.isPending}
          >
            {t("common.save")}
          </Button>
        </form>
      )}

      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}

      <MissingLearner journey={journey.data} movements={view} onNotice={onNotice} />

      {view.movements.length === 0 ? (
        <EmptyState title={t("m66.movements.empty")} />
      ) : (
        <ul aria-label={t("m66.movements.listLabel")} className="space-y-1.5">
          {view.movements.map((m) => (
            <li
              key={m.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-default px-2.5 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-text-primary">{m.personName}</span>
                <Badge tone="info">{t(`m66.movements.kind.${camel(m.kind)}`)}</Badge>
                <span className="text-text-secondary">{m.checkpointName}</span>
                {m.accompanyingStaffName && (
                  <span className="text-text-secondary">
                    {t("m66.movements.withStaff", { staff: m.accompanyingStaffName })}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-x-3 text-text-secondary">
                <span>{formatDateTime(m.recordedAt, { locale: safeLocale, timeZone })}</span>
                <span>{m.recordedByName}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
