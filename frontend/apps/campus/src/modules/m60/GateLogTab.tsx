import {
  GateSubjectKindSchema,
  type GateLogEntry,
  type GateSubjectKind,
  type VisitorPass,
} from "@nexus/contracts";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useGateLog,
  useRecordGateEntry,
  useVisitorPasses,
  useVisitorPassesByIds,
} from "@nexus/services";
import { GateDesk } from "./GateDesk";
import { GatePapers } from "./GatePapers";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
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
  const t = useText();
  const [kind, setKind] = useState<GateSubjectKind | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState(kind);
  const recent = useGateLog({ page: 1, pageSize: 100 });
  const entries = useGateLog({ ...(kind ? { subjectKind: kind } : {}), ...pageOf(paging) });
  // The form works without a network: the visitors who may pass the gate now are kept ready.
  const inside = useVisitorPasses({ status: "checked_in" }, visitorRead);
  const expected = useVisitorPasses({ status: "pre_registered" }, visitorRead);
  const shown = useVisitorPassesByIds(
    (entries.data?.items ?? []).map((row) =>
      row.subjectKind === "visitor" ? row.subjectRefId : null,
    ),
    visitorRead,
  );
  const record = useRecordGateEntry();
  const passList = [...(inside.data?.items ?? []), ...(expected.data?.items ?? [])];
  const gates = uniqueGates(recent.data?.items ?? entries.data?.items ?? []);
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
            setKind(event.target.value as GateSubjectKind | "");
          }}
        />
      </div>
      {entries.data && <GatePapers kind={kind} />}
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
              visitorName={shown.get(entry.subjectRefId ?? "")?.visitorName}
              gates={gates}
              passes={passList}
              record={record}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={entries.data} loading={entries.isPlaceholderData} />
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
