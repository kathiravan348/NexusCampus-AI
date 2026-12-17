import { GateSubjectKindSchema, type GateLogEntry, type GateSubjectKind } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useGateLog, useVisitorPasses } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./PassesTab";

/**
 * Gate log (M60, `m60.gate.record` only). Learner rows are location data of minors (D192 rule 1): the screen shows
 * "Learner", never a learner name or id. Visitors show the pass's name; vehicles their plate.
 */
export function GateLogTab() {
  const t = useText();
  const [kind, setKind] = useState<GateSubjectKind | "">("");
  const entries = useGateLog(kind === "" ? {} : { subjectKind: kind });
  const passes = useVisitorPasses();
  const names = new Map(passes.data?.items.map((pass) => [pass.id, pass.visitorName]));
  const options = [
    { value: "", label: t("m60.filter.allSubjects") },
    ...GateSubjectKindSchema.options.map((value) => ({
      value,
      label: t(`m60.gate.subject.${value}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m60.tab.gate")}</h2>
      <div className="max-w-xs">
        <Select
          label={t("m60.filter.subject")}
          options={options}
          value={kind}
          onChange={(event) => setKind(event.target.value as GateSubjectKind | "")}
        />
      </div>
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
}: {
  readonly entry: GateLogEntry;
  readonly visitorName: string | undefined;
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
    </li>
  );
}
