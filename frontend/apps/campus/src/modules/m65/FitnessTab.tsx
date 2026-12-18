import type { FitnessRecord } from "@nexus/contracts";
import {
  formatDate,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useFitnessRecords, useLearners, usePeople } from "@nexus/services";
import { EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { FitnessRecordDialog } from "./FitnessRecordDialog";
import { card } from "./TeamsTab";

/**
 * Restricted fitness records (M65, `m65.fitness.record` only; D192 rule 2, V-7).
 * Mounted only when the Fitness tab opens; no learner name, test name, value or note in a title, URL,
 * toast, live region or log.
 */
export function FitnessTab({ canReadLearners }: { readonly canReadLearners: boolean }) {
  const t = useText();
  const online = useOnline();
  const [learnerId, setLearnerId] = useState("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const records = useFitnessRecords(learnerId === "" ? {} : { learnerId });
  const staffName = useStaffName();

  const sorted = useMemo(
    () =>
      records.data
        ? [...records.data.items].sort((a, b) => b.testedOn.localeCompare(a.testedOn))
        : null,
    [records.data],
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m65.tab.fitness")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <FitnessRecordDialog onNotice={setNotice} />
          {!online && <p className="text-body-sm text-text-secondary">{t("m65.action.offline")}</p>}
        </div>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <p className="rounded-md border border-border-default bg-bg-raised px-3 py-2 text-body-sm text-text-secondary">
        {t("m65.fitness.restricted")}
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          {canReadLearners ? (
            <LearnerFilterSelect value={learnerId} onChange={setLearnerId} />
          ) : (
            <Select
              label={t("m65.filter.learner")}
              options={[{ value: "", label: t("m65.filter.allLearners") }]}
              value={learnerId}
              onChange={(event) => setLearnerId(event.target.value)}
            />
          )}
        </div>
      </div>
      {!sorted ? (
        <TimeQueryState query={records} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m65.tab.fitness")} className="space-y-3">
          {sorted.map((record) => (
            <FitnessRecordCard
              key={record.id}
              record={record}
              recorderName={staffName(record.recordedByStaffProfileId)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function LearnerFilterSelect({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();

  const options = useMemo(() => {
    const byPerson = new Map<string, string>();
    for (const p of people.data?.items ?? []) {
      byPerson.set(p.id, p.preferredName ?? p.legalName);
    }
    const items = (learners.data?.items ?? [])
      .map((learner) => ({
        value: learner.id,
        label: byPerson.get(learner.personId) ?? t("m65.learner.fallback"),
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [{ value: "", label: t("m65.filter.allLearners") }, ...items];
  }, [learners.data, people.data, t]);

  return (
    <Select
      label={t("m65.filter.learner")}
      options={options}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function FitnessRecordCard({
  record,
  recorderName,
}: {
  readonly record: FitnessRecord;
  readonly recorderName: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", record.learnerId);

  const formattedValue = t("m65.fitness.valueWithUnit", {
    value: formatNumber(record.value, safeLocale),
    unit: t(`m65.fitness.unit.${camel(record.unit)}`),
  });

  return (
    <li className={card}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="font-semibold text-text-primary">{learnerName}</h3>
          <span className="text-body-sm font-medium text-text-primary">{record.testName}</span>
        </div>
        <span className="text-body-sm font-semibold text-text-primary">{formattedValue}</span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
        <span>
          {t("m65.fitness.testedOn", {
            date: formatDate(record.testedOn, { locale: safeLocale, timeZone }),
          })}
        </span>
        <span>{t("m65.fitness.recordedBy", { name: recorderName })}</span>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m65.fitness.note", { note: record.notes ?? t("m65.common.none") })}
      </p>
    </li>
  );
}
