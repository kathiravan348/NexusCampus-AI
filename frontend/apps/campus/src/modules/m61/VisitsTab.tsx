import {
  PatientKindSchema,
  type ClinicOutcome,
  type ClinicVisit,
  type PatientKind,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useClinicVisits, useCloseClinicVisit, useOpenClinicVisit } from "@nexus/services";
import { Badge, EmptyState, Select, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { CloseVisitModal, type CloseVisitMutation } from "./CloseVisitForm";
import { OpenVisitModal } from "./OpenVisitForm";
import { usePatientName } from "./usePatientName";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

const OUTCOME_TONE: Readonly<Record<ClinicOutcome, "success" | "warning" | "danger">> = {
  returned_to_class: "success",
  rested: "success",
  sent_home: "warning",
  referred: "warning",
  hospital: "danger",
};

/** Clinic visits (M61, `m61.health.read`): sealed clinical text stays on screen only (V-2, V-7). */
export function VisitsTab() {
  const t = useText();
  const [openOnly, setOpenOnly] = useState(false);
  const [patientKind, setPatientKind] = useState<PatientKind | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const openVisit = useOpenClinicVisit();
  const closeVisit = useCloseClinicVisit();
  const visitsFilter = {
    ...(openOnly ? { open: true } : {}),
    ...(patientKind === "" ? {} : { patientKind }),
  };
  const paging = usePageState(JSON.stringify(visitsFilter));
  const visits = useClinicVisits({ ...visitsFilter, ...pageOf(paging) });

  const kindOptions = [
    { value: "", label: t("m61.filter.allPatients") },
    ...PatientKindSchema.options.map((value) => ({
      value,
      label: t(`m61.patient.${value}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m61.tab.visits")}</h2>
        <OpenVisitModal openVisit={openVisit} onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m61.filter.patientKind")}
            options={kindOptions}
            value={patientKind}
            onChange={(event) => setPatientKind(event.target.value as PatientKind | "")}
          />
        </div>
        <div className="flex min-h-11 items-center">
          <Switch
            label={t("m61.visit.openOnly")}
            checked={openOnly}
            onCheckedChange={setOpenOnly}
          />
        </div>
      </div>
      {!visits.data ? (
        <TimeQueryState query={visits} />
      ) : visits.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m61.tab.visits")} className="grid gap-2 sm:grid-cols-2">
          {visits.data.items.map((visit) => (
            <VisitCard key={visit.id} visit={visit} closeVisit={closeVisit} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={visits.data} loading={visits.isPlaceholderData} />
    </section>
  );
}

function VisitCard({
  visit,
  closeVisit,
  onNotice,
}: {
  readonly visit: ClinicVisit;
  readonly closeVisit: CloseVisitMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const patient = usePatientName(visit.patientKind, visit.patientRefId);
  const [expanded, setExpanded] = useState(false);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">{patient}</h3>
        <Badge tone={visit.outcome ? OUTCOME_TONE[visit.outcome] : "info"}>
          {visit.outcome ? t(`m61.visit.outcome.${camel(visit.outcome)}`) : t("m61.visit.open")}
        </Badge>
      </div>
      <p>{visit.complaint}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m61.visit.arrivedAt", { time: time(visit.arrivedAt) })}
      </p>
      {visit.leftAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m61.visit.leftAt", { time: time(visit.leftAt) })}
        </p>
      )}
      {visit.guardianNotifiedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m61.guardianNotifiedAt", { time: time(visit.guardianNotifiedAt) })}
        </p>
      )}
      {visit.assessment && (
        <div className="pt-1">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="min-h-11 rounded-md px-2 text-start text-body-sm font-medium text-brand-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
          >
            {expanded ? t("m61.visit.hideAssessment") : t("m61.visit.showAssessment")}
          </button>
          {expanded && (
            <p className="mt-1 rounded-md bg-bg-raised p-2 text-body-sm text-text-primary">
              {visit.assessment}
            </p>
          )}
        </div>
      )}
      {visit.leftAt === null && (
        <div className="pt-1">
          <CloseVisitModal visit={visit} closeVisit={closeVisit} onNotice={onNotice} />
        </div>
      )}
    </li>
  );
}
