import type { RiskDecision, RiskSignal, RiskSignalLevel } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useRiskSignals } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./PointsTab";
import { RiskDecisionControls, RiskSignalSwitchPanel } from "./RiskSignalControls";

const LEVEL_TONE: Readonly<Record<RiskSignalLevel, "warning" | "danger">> = {
  watch: "warning",
  elevated: "danger",
};

const DECISION_TONE: Readonly<Record<RiskDecision, "info" | "success" | "neutral">> = {
  pending: "info",
  acted_on: "success",
  dismissed: "neutral",
};

/**
 * AI risk signals (M62, `m62.safeguarding.manage`, D199, D203, A-3…A-5).
 * Pending signals require a trained human to confirm Acted on / Dismiss; switch requires PIA file id.
 */
export function RiskSignalsTab() {
  const t = useText();
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState();
  const signals = useRiskSignals(pageOf(paging));

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m62.tab.riskSignals")}</h2>
      <p className="rounded-md border border-border-default bg-bg-raised px-3 py-2 text-body-sm text-text-secondary">
        {t("m62.risk.aiNote")}
      </p>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      <RiskSignalSwitchPanel onNotice={setNotice} />
      {!signals.data ? (
        <TimeQueryState query={signals} />
      ) : signals.data.items.length === 0 ? (
        <EmptyState title={t("m62.risk.empty")} />
      ) : (
        <ul aria-label={t("m62.tab.riskSignals")} className="grid gap-2 sm:grid-cols-2">
          {signals.data.items.map((signal) => (
            <SignalCard key={signal.id} signal={signal} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={signals.data} loading={signals.isPlaceholderData} />
    </section>
  );
}

function SignalCard({
  signal,
  onNotice,
}: {
  readonly signal: RiskSignal;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learner = usePatientName("learner", signal.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{learner}</h3>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone="info">{t("m62.risk.aiLabel")}</Badge>
          <Badge tone={LEVEL_TONE[signal.level]}>
            {t(`m62.risk.level.${camel(signal.level)}`)}
          </Badge>
        </div>
      </div>
      <ul className="list-disc space-y-0.5 ps-5 text-body-sm text-text-primary">
        {signal.reasons.map((reason) => (
          <li key={reason}>{reason}</li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Badge tone={DECISION_TONE[signal.decision]}>
          {t(`m62.risk.decision.${camel(signal.decision)}`)}
        </Badge>
        {signal.decidedAt && (
          <span className="text-body-sm text-text-secondary">
            {t("m62.risk.decidedAt", {
              time: formatDateTime(signal.decidedAt, { locale: safeLocale, timeZone }),
            })}
          </span>
        )}
      </div>
      <RiskDecisionControls signal={signal} onNotice={onNotice} />
    </li>
  );
}
