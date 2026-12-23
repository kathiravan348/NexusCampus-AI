import type { IotEnergySuggestion } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useIotDevices, useIotEnergyMeters, useIotEnergySuggestions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { DecideIdea } from "./DecideIdea";
import { card, MoreRows, useFormats } from "./shared";

const DECISION = {
  pending: { key: "m80.decision.pending", tone: "warning" },
  accepted: { key: "m80.decision.accepted", tone: "success" },
  dismissed: { key: "m80.decision.dismissed", tone: "neutral" },
} as const satisfies Readonly<Record<IotEnergySuggestion["decision"], object>>;

const ACTION_KEY = {
  schedule_change: "m80.action.schedule",
  setpoint_change: "m80.action.setpoint",
  maintenance_check: "m80.action.maintenance",
} as const satisfies Readonly<Record<IotEnergySuggestion["action"], MessageKey>>;

/** Ideas from the AI, with their reasons; none changes a device by itself (D216 rule 2). */
export function EnergyTab() {
  const t = useText();
  const { time, number } = useFormats();
  const query = useIotEnergySuggestions();
  const meters = useIotEnergyMeters();
  const devices = useIotDevices();
  const rows = query.data?.items;
  const meterName = (meterId: string) => {
    const deviceId = meters.data?.items.find((meter) => meter.id === meterId)?.deviceId;
    return (
      devices.data?.items.find((device) => device.id === deviceId)?.name ??
      t("m80.kind.energyMeter")
    );
  };
  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m80.tab.energy")}</h2>
      <p className="text-text-secondary">{t("m80.energy.intro")}</p>
      {!rows ? (
        <TimeQueryState query={query} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m80.energy.empty")} />
      ) : (
        <>
          <ul aria-label={t("m80.tab.energy")} className="space-y-3">
            {rows.map((row) => (
              <li key={row.id} className={card}>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold text-text-primary">{t(ACTION_KEY[row.action])}</h3>
                  <Badge tone={DECISION[row.decision].tone}>{t(DECISION[row.decision].key)}</Badge>
                </div>
                <p>{row.summary}</p>
                <h4 className="font-semibold">{t("m80.energy.why")}</h4>
                <ul className="list-disc ps-5">
                  {row.reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
                {row.estimatedSavingKwh !== null && (
                  <p>{t("m80.energy.saving", { value: number(row.estimatedSavingKwh) })}</p>
                )}
                <p className="text-body-sm text-text-secondary">
                  {row.meterIds.map(meterName).join(" · ")}
                </p>
                <p className="text-body-sm text-text-secondary">
                  {row.decidedAt === null
                    ? t("m80.energy.suggested", { time: time(row.createdAt) })
                    : t("m80.energy.decided", { time: time(row.decidedAt) })}
                </p>
                <DecideIdea row={row} />
              </li>
            ))}
          </ul>
          {query.data && <MoreRows page={query.data} />}
        </>
      )}
    </section>
  );
}
