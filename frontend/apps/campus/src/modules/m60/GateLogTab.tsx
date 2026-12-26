import {
  GateSubjectKindSchema,
  type GateLogEntry,
  type GateSubjectKind,
  type VisitorPass,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useGateLog, useRecordGateEntry, useVisitorPasses } from "@nexus/services";
import { GateDesk } from "./GateDesk";
import { GatePapers } from "./GatePapers";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { GateEntryForm, type GateOption, type GateRecordMutation } from "./GateEntryForm";
import { card } from "./PassesTab";

function uniqueGates(entries: readonly GateLogEntry[]): readonly GateOption[] {
  const seen = new Set<string>();
  const out: GateOption[] = [];
  for (const entry of entries) {
    if (!seen.has(entry.gateId)) {
      seen.add(entry.gateId);
      out.push({ gateId: entry.gateId, campusId: entry.campusId });
    }
  }
  return out;
}

/**
 * Gate log (M60, `m60.gate.record` only). Learner rows are location data of minors (D192 rule 1): the screen shows
 * "Learner", never a learner name or id. Visitors show the pass's name; vehicles their plate.
 */
export function GateLogTab({ visitorRead }: { readonly visitorRead: boolean }) {
  const [page, setPage] = useState(1);
  const t = useText();
  const [kind, setKind] = useState<GateSubjectKind | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const allEntries = useGateLog();
  const entries = useGateLog({
    ...(page > 1 ? { page } : {}),
    ...(kind ? { subjectKind: kind } : {}),
  });
  const passes = useVisitorPasses({}, visitorRead);
  const record = useRecordGateEntry();
  const passList = visitorRead ? (passes.data?.items ?? []) : [];
  const names = new Map(passList.map((pass) => [pass.id, pass.visitorName]));
  const gates = uniqueGates(allEntries.data?.items ?? entries.data?.items ?? []);
  const options = [
    { value: "", label: t("m60.filter.allSubjects") },
    ...GateSubjectKindSchema.options.map((value) => ({
      value,
      label: t(`m60.gate.subject.${value}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m60.tab.gate")}</h2>
        <GateEntryForm gates={gates} passes={passList} record={record} onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      {visitorRead && <GateDesk />}
      <div className="max-w-xs">
        <Select
          label={t("m60.filter.subject")}
          options={options}
          value={kind}
          onChange={(event) => {
            setPage(1);
            setKind(event.target.value as GateSubjectKind | "");
          }}
        />
      </div>
      {entries.data && (
        <>
          <GatePapers kind={kind} />
          <div className="flex gap-2">
            {page > 1 && (
              <Button onClick={() => setPage(page - 1)}>{t("common.previousPage")}</Button>
            )}
            {page * entries.data.pageSize < entries.data.total && (
              <Button onClick={() => setPage(page + 1)}>{t("common.nextPage")}</Button>
            )}
          </div>
        </>
      )}
      {!entries.data ? (
        <TimeQueryState query={entries} />
      ) : entries.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m60.tab.gate")} className="space-y-2">
          {entries.data.items.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              visitorName={names.get(entry.subjectRefId ?? "")}
              gates={gates}
              passes={passList}
              record={record}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function EntryRow({
  entry,
  visitorName,
  gates,
  passes,
  record,
  onNotice,
}: {
  readonly entry: GateLogEntry;
  readonly visitorName: string | undefined;
  readonly gates: readonly GateOption[];
  readonly passes: readonly VisitorPass[];
  readonly record: GateRecordMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const subject =
    entry.subjectKind === "vehicle"
      ? entry.vehiclePlate
      : entry.subjectKind === "visitor"
        ? (visitorName ?? t("m60.gate.subject.visitor"))
        : t(`m60.gate.subject.${entry.subjectKind}`);

  return (
    <li className={card}>
      <p className="font-semibold">{subject}</p>
      <p className="text-body-sm">{formatDateTime(entry.at, { locale: safeLocale, timeZone })}</p>
      <div className="flex flex-wrap gap-2">
        <Badge>{t(`m60.gate.direction.${entry.direction}`)}</Badge>
        <Badge>{t(`m60.gate.method.${entry.method}`)}</Badge>
        {(entry.subjectKind === "visitor" || entry.subjectKind === "vehicle") && (
          <Badge>{t(`m60.gate.subject.${entry.subjectKind}`)}</Badge>
        )}
      </div>
      {entry.correctsEntryId && <p className="text-body-sm">{t("m60.gate.correction")}</p>}
      {entry.deviceId === null && <p className="text-body-sm">{t("m60.gate.desk")}</p>}
      {entry.subjectKind === "learner" && entry.direction === "in" && (
        <GatePapers kind="learner" arrival={entry.id} />
      )}
      <div className="pt-1">
        <GateEntryForm
          gates={gates}
          passes={passes}
          record={record}
          correctsEntry={entry}
          onNotice={onNotice}
        />
      </div>
    </li>
  );
}
