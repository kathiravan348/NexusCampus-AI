import type { JourneyView, TripMissingCase, TripMovementsView } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useEscalateMissingCase, useRecordMissingAction, useThisDeviceId } from "@nexus/services";
import { Badge, Button, Modal, Select } from "@nexus/ui-core";
import { useEffect, useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { m66ErrorKey } from "./actionError";
import { usePendingJourneyWrites } from "./journeyPending";

interface DisplayMissingCase {
  readonly id: string;
  readonly offlineOnly: boolean;
  readonly personName: string;
  readonly checkpointName: string;
  readonly openedAt: string;
  readonly openedByName: string;
  readonly lastConfirmedCheckpointName: string | null;
  readonly lastConfirmedAt: string | null;
  readonly status: TripMissingCase["status"];
  readonly familyCallStaffName: string | null;
  readonly familyCallMadeAt: string | null;
  readonly emergencyEventId: string | null;
  readonly foundCheckpointName: string | null;
}

/**
 * Missing-learner response panel (NEX-834, ENH-M66-008): shows short-count cases (server +
 * offline pending marks), last confirmed point/time, institution steps, staff call list,
 * offline device-clock countdown timer, single-owner family call, close, and two-confirmation
 * M85 escalation when M85 and `m85.emergency.manage` are active. Nothing starts automatically.
 */
export function MissingLearner({
  journey,
  movements,
  onNotice,
}: {
  readonly journey: JourneyView;
  readonly movements: TripMovementsView;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const deviceId = useThisDeviceId();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const pending = usePendingJourneyWrites(movements.tripId);
  const recordAction = useRecordMissingAction();
  const escalate = useEscalateMissingCase(movements.tripId);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<MessageKey | null>(null);
  const [foundTarget, setFoundTarget] = useState<string | null>(null);
  const [foundCp, setFoundCp] = useState("");
  const [escalateTarget, setEscalateTarget] = useState<string | null>(null);
  const [secondConfirm, setSecondConfirm] = useState(false);

  // A learner is found at a point of the day; night checks still give a case its place name.
  const dayPoints = journey.checkpoints.filter((cp) => !cp.kind.endsWith("_check"));

  const cases: readonly DisplayMissingCase[] = useMemo(() => {
    const list: DisplayMissingCase[] = movements.missingCases.map((c) => ({
      id: c.id,
      offlineOnly: false,
      personName: c.personName,
      checkpointName: c.checkpointName,
      openedAt: c.openedAt,
      openedByName: c.openedByName,
      lastConfirmedCheckpointName: c.lastConfirmedCheckpointName,
      lastConfirmedAt: c.lastConfirmedAt,
      status: c.status,
      familyCallStaffName: c.familyCallStaffName,
      familyCallMadeAt: c.familyCallMadeAt,
      emergencyEventId: c.emergencyEventId,
      foundCheckpointName: c.foundCheckpointName,
    }));
    const openKeys = new Set(
      movements.missingCases
        .filter((c) => c.status === "open")
        .map((c) => `${c.personKind}:${c.personRefId}`),
    );
    for (const mark of pending.marks) {
      if (mark.tripVersion !== journey.tripVersion || mark.status !== "missing") continue;
      const key = `${mark.personKind}:${mark.personRefId}`;
      if (openKeys.has(key)) continue;
      openKeys.add(key);
      const person = journey.participants.find(
        (p) => p.kind === mark.personKind && p.refId === mark.personRefId,
      );
      const cp = journey.checkpoints.find((c) => c.id === mark.checkpointId);
      let lastCpName: string | null = null;
      let lastAt: string | null = null;
      for (const c of journey.checkpoints) {
        const st = c.people.find((p) => p.kind === mark.personKind && p.refId === mark.personRefId);
        if (
          st?.status === "present" &&
          st.recordedAt &&
          (lastAt === null || Date.parse(st.recordedAt) > Date.parse(lastAt))
        ) {
          lastCpName = c.name;
          lastAt = st.recordedAt;
        }
      }
      list.push({
        id: `offline:${mark.clientId}`,
        offlineOnly: true,
        personName: person?.name ?? mark.personRefId,
        checkpointName: cp?.name ?? mark.checkpointId,
        openedAt: mark.recordedAt,
        openedByName: t("common.pending"),
        lastConfirmedCheckpointName: lastCpName,
        lastConfirmedAt: lastAt,
        status: "open",
        familyCallStaffName: null,
        familyCallMadeAt: null,
        emergencyEventId: null,
        foundCheckpointName: null,
      });
    }
    return list;
  }, [journey, movements.missingCases, pending.marks, t]);

  const hasOpen = cases.some((c) => c.status === "open");
  useEffect(() => {
    if (!hasOpen) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, [hasOpen]);

  if (cases.length === 0) return null;

  async function doAction(
    caseId: string,
    kind: "family_call_claimed" | "family_call_made" | "closed_found" | "closed_emergency",
    checkpointId?: string,
  ) {
    setError(null);
    try {
      const res = await recordAction.mutateAsync({
        tripId: movements.tripId,
        caseId,
        body: {
          kind,
          at: new Date().toISOString(),
          ...(checkpointId ? { checkpointId } : {}),
          clientId: globalThis.crypto.randomUUID(),
          ...(deviceId ? { deviceId } : {}),
        },
      });
      setFoundTarget(null);
      onNotice(res.queued ? "m66.missing.actionQueued" : "m66.missing.actionSaved");
    } catch (err) {
      setError(m66ErrorKey(err, { allowOffline: true }));
    }
  }

  async function doEscalate(caseId: string) {
    if (!secondConfirm) return;
    setError(null);
    try {
      await escalate.mutateAsync({
        caseId,
        body: {
          confirmedTwice: true,
          clientId: globalThis.crypto.randomUUID(),
          ...(deviceId ? { deviceId } : {}),
        },
      });
      setEscalateTarget(null);
      setSecondConfirm(false);
      onNotice("m66.missing.emergencyStarted");
    } catch (err) {
      setError(m66ErrorKey(err));
    }
  }

  return (
    <section
      aria-label={t("m66.missing.heading")}
      className="space-y-3 rounded-md border border-danger-border bg-danger-bg p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="font-medium text-danger-text">{t("m66.missing.heading")}</h5>
        <Badge tone="danger">
          {t("m66.missing.timerSetting", { minutes: movements.missingAlertMinutes })}
        </Badge>
      </div>

      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}

      <ul aria-label={t("m66.missing.casesLabel")} className="space-y-2">
        {cases.map((c) => {
          const elapsedMin = Math.max(0, Math.floor((nowMs - Date.parse(c.openedAt)) / 60_000));
          const remaining = Math.max(0, movements.missingAlertMinutes - elapsedMin);
          const timedOut = c.status === "open" && remaining === 0;
          return (
            <li
              key={c.id}
              className="space-y-2 rounded-md border border-border-default bg-surface-primary p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-text-primary">{c.personName}</span>
                  <Badge tone={c.status === "open" ? "danger" : "success"}>
                    {t(`m66.missing.status.${camel(c.status)}`)}
                  </Badge>
                  {c.offlineOnly && <Badge tone="info">{t("common.pending")}</Badge>}
                </div>
                {c.status === "open" && (
                  <Badge tone={timedOut ? "danger" : "warning"}>
                    {timedOut
                      ? t("m66.missing.timerElapsed")
                      : t("m66.missing.timerRemaining", { minutes: remaining })}
                  </Badge>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
                <span>
                  {t("m66.missing.shortAt", {
                    point: c.checkpointName,
                    staff: c.openedByName,
                  })}
                </span>
                <span>
                  {c.lastConfirmedCheckpointName && c.lastConfirmedAt
                    ? t("m66.missing.lastSeen", {
                        point: c.lastConfirmedCheckpointName,
                        time: formatDateTime(c.lastConfirmedAt, { locale: safeLocale, timeZone }),
                      })
                    : t("m66.missing.noLastSeen")}
                </span>
              </div>

              {c.familyCallStaffName && (
                <p className="text-text-secondary">
                  {c.familyCallMadeAt
                    ? t("m66.missing.familyCalled", {
                        staff: c.familyCallStaffName,
                        time: formatDateTime(c.familyCallMadeAt, { locale: safeLocale, timeZone }),
                      })
                    : t("m66.missing.familyCallClaimed", { staff: c.familyCallStaffName })}
                </p>
              )}

              {c.emergencyEventId && (
                <p className="text-text-secondary">{t("m66.missing.emergencyLinked")}</p>
              )}

              {timedOut && !c.emergencyEventId && (
                <p className="font-medium text-danger-text">
                  {movements.canStartEmergency
                    ? t("m66.missing.askStartEmergency")
                    : t("m66.missing.callEmergencyLead")}
                </p>
              )}

              {c.status === "open" && !c.offlineOnly && movements.canRecord && (
                <div className="flex flex-wrap gap-2">
                  {!c.familyCallStaffName && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      onClick={() => void doAction(c.id, "family_call_claimed")}
                    >
                      {t("m66.missing.takeFamilyCall")}
                    </Button>
                  )}
                  {c.familyCallStaffName && !c.familyCallMadeAt && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      onClick={() => void doAction(c.id, "family_call_made")}
                    >
                      {t("m66.missing.markFamilyCalled")}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-11"
                    onClick={() => {
                      setFoundCp(dayPoints[0]?.id ?? "");
                      setFoundTarget(c.id);
                    }}
                  >
                    {t("m66.missing.closeFound")}
                  </Button>
                  {c.emergencyEventId && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      onClick={() => void doAction(c.id, "closed_emergency")}
                    >
                      {t("m66.missing.closeEmergency")}
                    </Button>
                  )}
                  {timedOut && movements.canStartEmergency && !c.emergencyEventId && (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      className="min-h-11"
                      disabled={!online}
                      onClick={() => {
                        setSecondConfirm(false);
                        setEscalateTarget(c.id);
                      }}
                    >
                      {movements.activeEmergencyEventId
                        ? t("m66.missing.linkEmergency")
                        : t("m66.missing.startEmergency")}
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-1 rounded-md border border-border-default bg-surface-primary p-2.5">
          <p className="font-medium text-text-primary">{t("m66.missing.stepsHeading")}</p>
          <ol className="list-inside list-decimal space-y-1 text-text-secondary">
            {movements.steps.map((step) => (
              <li key={step}>{t(`m66.missing.step.${camel(step)}` as MessageKey)}</li>
            ))}
          </ol>
        </div>
        <div className="space-y-1 rounded-md border border-border-default bg-surface-primary p-2.5">
          <p className="font-medium text-text-primary">{t("m66.missing.callListHeading")}</p>
          <ul className="space-y-1 text-text-secondary">
            {movements.staffCallList.map((s) => (
              <li key={s.staffProfileId} className="flex flex-wrap justify-between gap-2">
                <span className="font-medium text-text-primary">{s.name}</span>
                <span>{s.phone ?? t("m66.missing.noPhone")}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <Modal
        open={foundTarget !== null}
        onOpenChange={(next) => {
          if (!next) setFoundTarget(null);
        }}
        title={t("m66.missing.closeFoundTitle")}
        size="md"
      >
        <div className="space-y-3">
          <p className="text-body-sm text-text-secondary">{t("m66.missing.closeFoundHint")}</p>
          <Select
            label={t("m66.movements.pointLabel")}
            options={dayPoints.map((cp) => ({ value: cp.id, label: cp.name }))}
            value={foundCp}
            className="min-h-11"
            onChange={(e) => setFoundCp(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              onClick={() => setFoundTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              className="min-h-11"
              disabled={!foundCp || recordAction.isPending}
              onClick={() => foundTarget && void doAction(foundTarget, "closed_found", foundCp)}
            >
              {t("common.save")}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={escalateTarget !== null}
        onOpenChange={(next) => {
          if (!next) setEscalateTarget(null);
        }}
        title={t("m66.missing.confirmEmergencyTitle")}
        size="md"
      >
        <div className="space-y-3">
          <p className="text-body-sm text-text-secondary">
            {t("m66.missing.confirmEmergencyBody")}
          </p>
          <label className="flex items-start gap-2 text-body-sm text-text-primary">
            <input
              type="checkbox"
              checked={secondConfirm}
              onChange={(e) => setSecondConfirm(e.target.checked)}
              className="mt-1"
            />
            <span>{t("m66.missing.confirmEmergencyCheck")}</span>
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              className="min-h-11"
              onClick={() => setEscalateTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              variant="danger"
              className="min-h-11"
              disabled={!secondConfirm || escalate.isPending}
              onClick={() => escalateTarget && void doEscalate(escalateTarget)}
            >
              {t("m66.missing.confirmEmergencyAction")}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
