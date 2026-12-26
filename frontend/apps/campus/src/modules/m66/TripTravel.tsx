import type { Trip } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useHiredDriverContacts, useTripDriverSheet, useTripTravel } from "@nexus/services";
import { Badge, Button, EmptyState, Modal } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { BusTravelDialog } from "./BusTravelDialog";
import { DrivingRuleDialog } from "./DrivingRuleDialog";
import { HiredBusDialog } from "./HiredBusDialog";
import type { StaffOption } from "./TripDialogs";

/**
 * M66 long journeys and hired buses section (NEX-835, ENH-M52-013, D333 (5)):
 * displays verified driving rule (or unconfigured warning — never calls unconfigured safe),
 * breaches with rule source, per-bus stops/drivers, hired-bus papers readiness, audited
 * online-only driver contacts, and printable learner-free driver sheet.
 */
export function TripTravel({
  trip,
  staffOptions,
  onNotice,
}: {
  readonly trip: Trip;
  readonly staffOptions: readonly StaffOption[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const travel = useTripTravel(trip.id);
  const [showContacts, setShowContacts] = useState(false);
  const [sheetBusId, setSheetBusId] = useState<string | null>(null);
  const contacts = useHiredDriverContacts(trip.id, showContacts && online);
  const sheet = useTripDriverSheet(trip.id, sheetBusId);

  if (!travel.data) return <TimeQueryState query={travel} />;
  const view = travel.data;
  const hasHired = view.buses.some((b) => b.hired !== null);

  return (
    <section aria-label={t("m66.travel.heading")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-medium text-text-primary">{t("m66.travel.heading")}</h4>
          {view.buses.length > 0 && (
            <Badge tone={view.allBusesReady ? "success" : "warning"}>
              {view.allBusesReady ? t("m66.travel.busesReady") : t("m66.travel.busesBlocked")}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DrivingRuleDialog view={view} onNotice={onNotice} />
          {hasHired && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              disabled={!online}
              onClick={() => setShowContacts((prev) => !prev)}
            >
              {showContacts ? t("m66.travel.hideContacts") : t("m66.travel.showContacts")}
            </Button>
          )}
        </div>
      </div>

      {view.drivingRule === null ? (
        <p className="rounded-md border border-border-default p-2.5 text-body-sm text-text-secondary">
          {t("m66.travel.noRuleNotice")}
        </p>
      ) : (
        <div className="space-y-1 rounded-md border border-border-default p-2.5 text-body-sm">
          <p className="font-medium text-text-primary">
            {t("m66.travel.ruleSummary", {
              drive: view.drivingRule.maxDriveMinutes,
              brk: view.drivingRule.minBreakMinutes,
              daily: view.drivingRule.maxDailyDriveMinutes,
            })}
          </p>
          <p className="text-text-secondary">
            {t("m66.travel.ruleSource", {
              source: view.drivingRule.source,
              staff: view.drivingRule.verifiedByName,
            })}
          </p>
        </div>
      )}

      {view.breaches.length > 0 && (
        <ul aria-label={t("m66.travel.breachesLabel")} className="space-y-1.5">
          {view.breaches.map((b, idx) => (
            <li
              key={`${b.busId}-${b.kind}-${idx}`}
              className="rounded-md border border-danger-border bg-danger-bg px-2.5 py-1.5 text-body-sm text-danger-text"
            >
              {t(`m66.travel.breach.${camel(b.kind)}` as MessageKey, {
                bus: b.busLabel,
                driver:
                  b.driverLabel ??
                  t("m66.travel.hiredDriverRole", { role: t(`m66.travel.role.${b.driverRole}`) }),
                actual: b.actualMinutes,
                limit: b.limitMinutes,
                source: b.source,
              })}
            </li>
          ))}
        </ul>
      )}

      {view.buses.length === 0 ? (
        <EmptyState title={t("m66.travel.noBuses")} />
      ) : (
        <ul aria-label={t("m66.travel.busesLabel")} className="space-y-2">
          {view.buses.map((bus) => {
            const contact = showContacts
              ? contacts.data?.items.find((c) => c.busId === bus.busId)
              : undefined;
            return (
              <li key={bus.busId} className="space-y-2 rounded-md border border-border-default p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-text-primary">{bus.label}</span>
                    {bus.isHired && <Badge tone="info">{t("m66.travel.hiredBadge")}</Badge>}
                    <Badge tone={bus.readyForDeparture ? "success" : "warning"}>
                      {bus.readyForDeparture
                        ? t("m66.travel.readyBadge")
                        : t("m66.travel.blockedBadge")}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <BusTravelDialog
                      view={view}
                      bus={bus}
                      staffOptions={staffOptions}
                      onNotice={onNotice}
                    />
                    <HiredBusDialog view={view} bus={bus} onNotice={onNotice} />
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      className="min-h-11"
                      onClick={() => setSheetBusId(bus.busId)}
                    >
                      {t("m66.travel.driverSheetButton")}
                    </Button>
                  </div>
                </div>

                {!bus.isHired && bus.vehicleId === null && (
                  <p className="text-danger-text">{t("m66.travel.vehicleMissing")}</p>
                )}
                {bus.ownVehiclePlate && (
                  <p className="text-text-secondary">{bus.ownVehiclePlate}</p>
                )}
                {bus.ownFitnessValid === false && (
                  <p className="text-danger-text">{t("m66.travel.fitnessMissing")}</p>
                )}

                {bus.hired && (
                  <div className="space-y-1 text-text-secondary">
                    <p>
                      {bus.hired.company} · {bus.hired.plate}
                    </p>
                    {contact && (
                      <p className="text-text-primary">
                        {t("m66.travel.driverContactLine", {
                          name: contact.driverName ?? "—",
                          phone: contact.driverPhone ?? "—",
                        })}
                      </p>
                    )}
                    {(bus.hired.missingPapers.length > 0 || bus.hired.expiredPapers.length > 0) && (
                      <p className="text-danger-text">
                        {t("m66.travel.papersIncomplete", {
                          missing: bus.hired.missingPapers.length,
                          expired: bus.hired.expiredPapers.length,
                        })}
                      </p>
                    )}
                  </div>
                )}

                {bus.stops.length > 0 && (
                  <ul className="space-y-1 text-text-secondary">
                    {bus.stops.map((s) => (
                      <li key={s.id}>
                        {t(`m66.travel.stopKind.${camel(s.kind)}` as MessageKey)} · {s.place} ·{" "}
                        {formatDateTime(s.plannedAt, { locale: safeLocale, timeZone })} ·{" "}
                        {t("m66.travel.stopMinutes", { minutes: s.minutes })}
                      </li>
                    ))}
                  </ul>
                )}

                {bus.drivers.length > 0 && (
                  <ul className="space-y-1 text-text-secondary">
                    {bus.drivers.map((d) => (
                      <li key={d.id}>
                        {t("m66.travel.driverLine", {
                          role: t(`m66.travel.role.${d.role}`),
                          name: d.driverName ?? t("m66.travel.hiredDriver"),
                          from: formatDateTime(d.startsAt, { locale: safeLocale, timeZone }),
                          to: formatDateTime(d.endsAt, { locale: safeLocale, timeZone }),
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={sheetBusId !== null}
        onOpenChange={(next) => {
          if (!next) setSheetBusId(null);
        }}
        title={t("m66.travel.driverSheetTitle")}
        size="md"
      >
        {!sheet.data ? (
          <TimeQueryState query={sheet} />
        ) : (
          <div className="space-y-3 text-body-sm">
            <p className="text-text-secondary">{t("m66.travel.driverSheetHint")}</p>
            <div
              data-print-area
              data-theme="light"
              className="space-y-3 bg-bg-surface text-text-primary"
            >
              <div className="space-y-1 rounded-md border border-border-default p-3">
                <p className="font-medium text-text-primary">
                  {sheet.data.tripTitle} · {sheet.data.busLabel}
                </p>
                <p className="text-text-secondary">{sheet.data.destination}</p>
                <p className="text-text-primary">
                  {t("m66.travel.driverSheetSchool", {
                    school: sheet.data.schoolName,
                    phone: sheet.data.schoolPhone ?? t("m66.missing.noPhone"),
                  })}
                </p>
              </div>
              {sheet.data.stops.length === 0 ? (
                <EmptyState title={t("m66.travel.noStops")} />
              ) : (
                <ol className="space-y-1.5">
                  {sheet.data.stops.map((s, idx) => (
                    <li
                      key={`${s.plannedAt}-${idx}`}
                      className="rounded-md border border-border-default p-2"
                    >
                      <span className="font-medium text-text-primary">{s.place}</span> ·{" "}
                      {formatDateTime(s.plannedAt, {
                        locale: safeLocale,
                        timeZone: sheet.data.timeZone,
                      })}{" "}
                      · {t("m66.travel.stopMinutes", { minutes: s.minutes })}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                className="min-h-11"
                onClick={() => window.print()}
              >
                {t("m66.travel.printDriverSheet")}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
