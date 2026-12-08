import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useEquipmentCalibrations,
  useLabRiskChecks,
  useLabSafetyLogEntries,
  useRooms,
  type useAssets,
  type usePracticalCompetencies,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";

const card =
  "min-w-0 space-y-2 break-words rounded-lg border border-border-default bg-bg-surface p-3";
const heading = "text-section-title font-semibold text-text-primary";

export function SafetyTab({
  assets,
  competencies,
}: {
  readonly assets: ReturnType<typeof useAssets>;
  readonly competencies: ReturnType<typeof usePracticalCompetencies> | null;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const calendarDate = useCalendarDate();
  const logs = useLabSafetyLogEntries();
  const risks = useLabRiskChecks();
  const calibrations = useEquipmentCalibrations();
  const rooms = useRooms();
  const roomNames = new Map(rooms.data?.items.map((room) => [room.id, room.name]));
  const assetNames = new Map(assets.data?.items.map((asset) => [asset.id, asset.name]));

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h2 className={heading}>{t("m89.safety.log")}</h2>
        {!logs.data ? (
          <TimeQueryState query={logs} />
        ) : logs.data.items.length === 0 ? (
          <EmptyState title={t("m89.safety.logEmpty")} />
        ) : (
          <ul aria-label={t("m89.safety.log")} className="space-y-2">
            {logs.data.items.map((row) => (
              <li key={row.id} className={card}>
                <Badge>{t(`m89.logKind.${camel(row.kind)}`)}</Badge>
                <p>{t("m89.safety.room", { room: roomNames.get(row.roomId) ?? row.roomId })}</p>
                {row.quantity !== null && row.unit !== null && (
                  <p>
                    {t("m89.safety.quantity", {
                      quantity: formatNumber(row.quantity, safeLocale),
                      unit: t(`m89.unit.${camel(row.unit)}`),
                    })}
                  </p>
                )}
                <p className="text-body-sm text-text-secondary">
                  {t("m89.safety.loggedAt", {
                    date: formatDateTime(row.occurredAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className={heading}>{t("m89.safety.risks")}</h2>
        {!risks.data ? (
          <TimeQueryState query={risks} />
        ) : risks.data.items.length === 0 ? (
          <EmptyState title={t("m89.safety.risksEmpty")} />
        ) : (
          <ul aria-label={t("m89.safety.risks")} className="space-y-2">
            {risks.data.items.map((row) => (
              <li key={row.id} className={card}>
                <h3 className="font-semibold">{row.sessionLabel}</h3>
                <p>{t("m89.safety.room", { room: roomNames.get(row.roomId) ?? row.roomId })}</p>
                <Badge tone={row.outcome === "blocked" ? "danger" : "success"}>
                  {t(`m89.riskOutcome.${camel(row.outcome)}`)}
                </Badge>
                <ul className="list-disc space-y-1 ps-5">
                  {row.items.map((item) => (
                    <li key={item.key}>
                      {t("m89.safety.riskItem", {
                        item: item.label,
                        result: t(`m89.result.${camel(item.result)}`),
                      })}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className={heading}>{t("m89.safety.calibrations")}</h2>
        {!calibrations.data ? (
          <TimeQueryState query={calibrations} />
        ) : calibrations.data.items.length === 0 ? (
          <EmptyState title={t("m89.safety.calibrationsEmpty")} />
        ) : (
          <ul aria-label={t("m89.safety.calibrations")} className="space-y-2">
            {calibrations.data.items.map((row) => (
              <li key={row.id} className={card}>
                <h3 className="font-semibold">
                  {t("m89.safety.asset", { asset: assetNames.get(row.assetId) ?? row.assetId })}
                </h3>
                <p>{t(`m89.calibrationKind.${camel(row.kind)}`)}</p>
                <Badge tone={row.result === "fail" ? "danger" : "neutral"}>
                  {t(`m89.result.${camel(row.result)}`)}
                </Badge>
                <p className="text-body-sm text-text-secondary">
                  {row.validUntil
                    ? t("m89.safety.due", { date: calendarDate(row.validUntil) })
                    : t("m89.safety.noDue")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
      {competencies && (
        <section className="space-y-3">
          <h2 className={heading}>{t("m89.practical.competencies")}</h2>
          {!competencies.data ? (
            <TimeQueryState query={competencies} />
          ) : competencies.data.items.length === 0 ? (
            <EmptyState title={t("m89.practical.competenciesEmpty")} />
          ) : (
            <ul aria-label={t("m89.practical.competencies")} className="space-y-2">
              {competencies.data.items.map((row) => (
                <li key={row.id} className={card}>
                  <h3 className="font-semibold">{row.title}</h3>
                  <Badge>{t(`m89.competencyKind.${camel(row.kind)}`)}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
