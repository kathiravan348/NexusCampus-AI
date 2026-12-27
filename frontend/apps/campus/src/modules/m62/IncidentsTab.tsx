import {
  BehaviourSeveritySchema,
  type BehaviourIncident,
  type BehaviourSeverity,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useBehaviourIncidents } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { AlertTriangle } from "lucide-react";
import { Fragment, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { EscalateIncidentModal } from "./IncidentEscalate";
import { IncidentForm } from "./IncidentForm";
import { card } from "./PointsTab";

const SEVERITY_TONE: Readonly<Record<BehaviourSeverity, "neutral" | "warning" | "danger">> = {
  low: "neutral",
  medium: "warning",
  high: "danger",
};

/** Behaviour incidents (M62, `m62.behaviour.read`): sealed narrative stays in expandable detail. */
export function IncidentsTab() {
  const t = useText();
  const [severity, setSeverity] = useState<BehaviourSeverity | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const incidentsFilter = severity === "" ? {} : { severity };
  const paging = usePageState(JSON.stringify(incidentsFilter));
  const incidents = useBehaviourIncidents({ ...incidentsFilter, ...pageOf(paging) });

  const options = [
    { value: "", label: t("m62.filter.allSeverities") },
    ...BehaviourSeveritySchema.options.map((value) => ({
      value,
      label: t(`m62.incident.severity.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m62.tab.incidents")}</h2>
        <IncidentForm onNotice={setNotice} />
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      <div className="max-w-xs">
        <Select
          label={t("m62.filter.severity")}
          options={options}
          value={severity}
          onChange={(event) => setSeverity(event.target.value as BehaviourSeverity | "")}
        />
      </div>
      {!incidents.data ? (
        <TimeQueryState query={incidents} />
      ) : incidents.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m62.tab.incidents")} className="grid gap-2 sm:grid-cols-2">
          {incidents.data.items.map((incident) => (
            <IncidentCard key={incident.id} incident={incident} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={incidents.data} loading={incidents.isPlaceholderData} />
    </section>
  );
}

function LearnerLabel({ learnerId }: { readonly learnerId: string }) {
  return <>{usePatientName("learner", learnerId)}</>;
}

function IncidentCard({
  incident,
  onNotice,
}: {
  readonly incident: BehaviourIncident;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const [expanded, setExpanded] = useState(false);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">
          {incident.learnerIds.map((learnerId, index) => (
            <Fragment key={learnerId}>
              {index > 0 ? ", " : ""}
              <LearnerLabel learnerId={learnerId} />
            </Fragment>
          ))}
        </h3>
        <Badge tone={SEVERITY_TONE[incident.severity]}>
          <span className="inline-flex items-center gap-1">
            {incident.severity === "high" && (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            {t(`m62.incident.severity.${camel(incident.severity)}`)}
          </span>
        </Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m62.incident.occurredAt", { time: time(incident.occurredAt) })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m62.incident.place", { place: incident.place })}
      </p>
      {incident.guardianNotifiedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m62.incident.guardianNotifiedAt", { time: time(incident.guardianNotifiedAt) })}
        </p>
      )}
      {incident.escalatedCaseId !== null ? (
        <div className="flex flex-wrap gap-2 pt-1">
          <Badge tone="warning">{t("m62.incident.escalated")}</Badge>
        </div>
      ) : (
        <div className="pt-1">
          <EscalateIncidentModal incident={incident} onNotice={onNotice} />
        </div>
      )}
      <div className="pt-1">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((prev) => !prev)}
          className="min-h-11 rounded-md px-2 text-start text-body-sm font-medium text-brand-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          {expanded ? t("m62.incident.hideDetails") : t("m62.incident.showDetails")}
        </button>
        {expanded && (
          <div className="mt-1 space-y-1 rounded-md bg-bg-raised p-2 text-body-sm text-text-primary">
            <p>{incident.narrative}</p>
            {incident.actionTaken && (
              <p className="text-text-secondary">
                {t("m62.incident.actionTaken", { action: incident.actionTaken })}
              </p>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
