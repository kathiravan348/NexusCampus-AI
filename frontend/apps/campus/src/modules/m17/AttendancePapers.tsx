import {
  AttendancePaperInputSchema,
  type AttendancePaper,
  type AttendancePaperInput,
  type AttendanceSession,
} from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAttendancePaper, useAttendanceRoster, useLearners, usePeople } from "@nexus/services";
import { Button, Card, Input, Paper, printPaper, Select } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { downloadXlsx } from "../../app/xlsx";
import { paperTables, STATUS_CODE, STATUS_LABEL, STATUSES } from "./paperTables";
import "./papers.css";

const KINDS = AttendancePaperInputSchema.shape.kind.options;
const MODES = AttendancePaperInputSchema.shape.mode.options;

/** Monthly register, learner card or shortage list of one class, printed (or saved as PDF) or as Excel. */
export function AttendancePapers({
  group,
  sessions,
}: {
  readonly group: string;
  readonly sessions: readonly AttendanceSession[];
}) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const action = useOnlineAction();
  const prepare = useAttendancePaper();
  const owner = useRef<HTMLElement>(null);
  const [kind, setKind] = useState<AttendancePaperInput["kind"]>("register");
  const [month, setMonth] = useState("");
  const [mode, setMode] = useState<AttendancePaperInput["mode"] | null>(null);
  const [learner, setLearner] = useState("");
  const [threshold, setThreshold] = useState("75");
  const [notice, setNotice] = useState<"empty" | "none" | null>(null);
  const [copy, setCopy] = useState<{ paper: AttendancePaper; input: AttendancePaperInput }>();

  const newest = [...sessions].sort((a, b) => b.date.localeCompare(a.date));
  const months = [...new Set(newest.map((s) => s.date.slice(0, 7)))];
  const modes = MODES.filter((value) => sessions.some((s) => s.mode === value));
  const chosenMonth = months.includes(month) ? month : (months[0] ?? "");
  const lastOfMonth = newest.find((s) => s.date.startsWith(chosenMonth + "-"));
  const roster = useAttendanceRoster(kind === "card" ? (lastOfMonth?.id ?? null) : null);
  const people = new Map(
    usePeople().data?.items.map((p) => [p.id, p.preferredName ?? p.legalName]),
  );
  const names = new Map(useLearners().data?.items.map((l) => [l.id, people.get(l.personId)]));
  const learners = (roster.data?.items ?? []).map(({ learnerId, rollNumber }) => ({
    value: learnerId,
    label: [rollNumber, names.get(learnerId)].filter(Boolean).join(" · ") || learnerId,
  }));
  if (months.length === 0 || modes.length === 0) return null;

  const formatDay = (date: string, long: boolean) =>
    long ? formatDate(date, { locale, timeZone: "UTC" }) : String(Number(date.slice(8)));
  const monthName = (value: string) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: "UTC",
      calendar: "gregory",
      month: "long",
      year: "numeric",
    }).format(new Date(value + "-01"));
  const inputFor = (output: AttendancePaperInput["output"]) =>
    AttendancePaperInputSchema.safeParse({
      kind,
      output,
      classGroupId: group,
      month: chosenMonth,
      mode: mode ?? modes[0],
      learnerId: kind === "card" ? learner || null : null,
      threshold: kind === "shortage" ? Number(threshold) : null,
    });
  const ready = inputFor("print").success;

  async function make(output: AttendancePaperInput["output"]) {
    const input = inputFor(output);
    if (!input.success) return;
    setNotice(null);
    let missing: "empty" | "none" | null = null;
    const ok = await action.run(async () => {
      try {
        const paper = await prepare.mutateAsync(input.data);
        if (!owner.current) return;
        missing = paper.sessions.length === 0 ? "empty" : paper.rows.length === 0 ? "none" : null;
        if (missing) return;
        if (output === "print") {
          flushSync(() => setCopy({ paper, input: input.data }));
          await printPaper(owner.current);
          return;
        }
        const tables = paperTables(kind, paper, t, formatDay, output);
        downloadXlsx(`attendance-${kind}-${input.data.month}`, [
          [t(`m17.paper.${kind}`), paper.className, monthName(input.data.month)],
          [t("m17.paper.rule")],
          ...(paper.openSessions ? [[t("m17.paper.open", { count: paper.openSessions })]] : []),
          ...tables.flatMap(({ head, rows }) => [[], head, ...rows]),
        ]);
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m17.paper.done");
    if (ok) setNotice(missing);
  }

  return (
    <section ref={owner}>
      <Card title={t("m17.paper.title")}>
        <div className="space-y-3">
          <p className="text-body-sm text-text-secondary">{t("m17.paper.rule")}</p>
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label={t("m17.paper.kind")}
              value={kind}
              options={KINDS.map((value) => ({ value, label: t(`m17.paper.${value}`) }))}
              onChange={(e) => setKind(KINDS.find((v) => v === e.target.value) ?? "register")}
            />
            <Select
              label={t("m17.paper.month")}
              value={chosenMonth}
              options={months.map((value) => ({ value, label: monthName(value) }))}
              onChange={(e) => {
                setMonth(e.target.value);
                setLearner("");
              }}
            />
            {modes.length > 1 && (
              <Select
                label={t("m17.paper.mode")}
                value={mode ?? modes[0]!}
                options={modes.map((value) => ({ value, label: t(`m17.mode.${value}`) }))}
                onChange={(e) => setMode(modes.find((v) => v === e.target.value) ?? null)}
              />
            )}
            {kind === "card" && (
              <Select
                label={t("m17.paper.learner")}
                placeholder={t("common.selectOption")}
                value={learner}
                options={learners}
                onChange={(e) => setLearner(e.target.value)}
              />
            )}
            {kind === "shortage" && (
              <Input
                type="number"
                min={1}
                max={100}
                label={t("m17.paper.threshold")}
                value={threshold}
                onChange={(e) => setThreshold(e.target.value)}
              />
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {(["print", "xlsx"] as const).map((output) => (
              <Button
                key={output}
                variant="secondary"
                className="min-h-11"
                disabled={!ready || action.disabled}
                onClick={() => void make(output)}
              >
                {t(output === "print" ? "m17.paper.print" : "m17.paper.excel")}
              </Button>
            ))}
          </div>
          {notice ? (
            <p role="status">{t(`m17.paper.${notice}`)}</p>
          ) : (
            <ActionResult action={action} />
          )}
        </div>
      </Card>
      {copy && (
        <Paper
          printOnly
          sensitive
          format="a4"
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
          className="attendance-paper"
        >
          <h1 className="text-page-title">{t(`m17.paper.${copy.input.kind}`)}</h1>
          <p>
            {copy.paper.className} · {monthName(copy.input.month)} ·{" "}
            {t(`m17.mode.${copy.input.mode}`)}
            {copy.input.threshold !== null &&
              ` · ${t("m17.paper.threshold")}: ${copy.input.threshold}`}
          </p>
          <p>{t("m17.paper.rule")}</p>
          {copy.paper.openSessions > 0 && (
            <p>{t("m17.paper.open", { count: copy.paper.openSessions })}</p>
          )}
          {copy.input.kind === "register" && (
            <p>{STATUSES.map((s) => `${t(STATUS_CODE[s])} = ${t(STATUS_LABEL[s])}`).join(" · ")}</p>
          )}
          {paperTables(copy.input.kind, copy.paper, t, formatDay, "print").map((table, i) => (
            <table key={i}>
              <thead>
                <tr>
                  {table.head.map((text, at) => (
                    <th key={at} scope="col">
                      {text}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, at) => (
                  <tr key={at}>
                    {row.map((value, column) => (
                      <td key={column}>{value ?? "–"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </Paper>
      )}
    </section>
  );
}
