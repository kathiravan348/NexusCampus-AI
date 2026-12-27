import { InjuryLevelSchema, type HealthIncident, type InjuryLevel } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useHealthIncidents } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { IncidentFormModal } from "./IncidentForm";
import { usePatientName } from "./usePatientName";
import { card } from "./VisitsTab";

const INJURY_TONE: Readonly<Record<InjuryLevel, "neutral" | "info" | "warning" | "danger">> = {
  none: "neutral",
  minor: "info",
  needs_treatment: "warning",
  serious: "danger",
};

/** Health incidents (M61, `m61.health.read`): sealed description stays on screen only (V-2, V-7). */
export function IncidentsTab() {
  const t = useText();
  const [injury, setInjury] = useState<InjuryLevel | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const incidentsFilter = injury === "" ? {} : { injury };
  const paging = usePageState(JSON.stringify(incidentsFilter));
  const incidents = useHealthIncidents({ ...incidentsFilter, ...pageOf(paging) });

  const options = [
    { value: "", label: t("m61.filter.allInjuries") },
    ...InjuryLevelSchema.options.map((value) => ({
      value,
      label: t(`m61.incident.injury.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m61.tab.incidents")}</h2>
        <IncidentFormModal onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m61.filter.injury")}
          options={options}
          value={injury}
          onChange={(event) => setInjury(event.target.value as InjuryLevel | "")}
        />
      </div>
      {!incidents.data ? (
        <TimeQueryState query={incidents} />
      ) : incidents.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m61.tab.incidents")} className="grid gap-2 sm:grid-cols-2">
          {incidents.data.items.map((incident) => (
            <IncidentCard key={incident.id} incident={incident} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={incidents.data} loading={incidents.isPlaceholderData} />
    </section>
  );
}

function IncidentCard({ incident }: { readonly incident: HealthIncident }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const learner = usePatientName("learner", incident.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{learner}</h3>
        <Badge tone={INJURY_TONE[incident.injury]}>
          {t(`m61.incident.injury.${camel(incident.injury)}`)}
        </Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m61.incident.occurredAt", { time: time(incident.occurredAt) })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m61.incident.place", { place: incident.place })}
      </p>
      <p>{incident.description}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        {incident.emergencyEventId !== null && (
          <Badge tone="warning">{t("m61.incident.duringEmergency")}</Badge>
        )}
      </div>
      {incident.guardianNotifiedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m61.guardianNotifiedAt", { time: time(incident.guardianNotifiedAt) })}
        </p>
      )}
    </li>
  );
}
