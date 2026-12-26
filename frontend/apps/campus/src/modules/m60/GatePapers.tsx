import type { GateSubjectKind } from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useGateRegister } from "@nexus/services";
import { Button, Paper, printPaper } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { PaperTables, type PaperTable } from "../../app/PaperTables";
import { useRuntime } from "../../app/TenantRuntime";
import { downloadXlsx } from "../../app/xlsx";

export function GatePapers({
  kind,
  arrival,
}: {
  readonly kind: GateSubjectKind | "";
  readonly arrival?: string;
}) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const register = useGateRegister();
  const action = useOnlineAction();
  const owner = useRef<HTMLElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const [table, setTable] = useState<PaperTable>();
  const title = arrival ? t("m60.desk.slip") : t("m60.tab.gate");
  function prepare(excel: boolean) {
    void action.run(async () => {
      const controller = new AbortController();
      request.current = controller;
      // Corrections may change subject, so check arrivals against the entire log.
      const entries = await register(
        kind && !arrival ? { subjectKind: kind } : {},
        controller.signal,
      );
      if (controller.signal.aborted || !owner.current) return;
      const selected = arrival
        ? entries.filter(
            (e) => e.id === arrival && e.direction === "in" && e.subjectKind === "learner",
          )
        : entries;
      if (!selected.length || (arrival && entries.some((e) => e.correctsEntryId === arrival)))
        throw new Error("Unavailable");
      const paper = {
        head: [
          t("m60.desk.time"),
          t("m60.filter.subject"),
          t("m60.desk.direction"),
          t("m60.desk.method"),
          t("m60.desk.note"),
        ],
        rows: selected.map((e) => [
          formatDateTime(e.at, { locale, timeZone: runtime.timeZone }),
          t(`m60.gate.subject.${e.subjectKind}`),
          t(`m60.gate.direction.${e.direction}`),
          t(`m60.gate.method.${e.method}`),
          e.correctsEntryId ? t("m60.gate.correction") : "",
        ]),
      };
      if (excel) {
        downloadXlsx("gate-register", [paper.head, ...paper.rows]);
        return;
      }
      flushSync(() => setTable(paper));
      try {
        await printPaper(owner.current);
      } finally {
        setTable(undefined);
      }
    }, "m60.desk.prepared");
  }
  return (
    <section ref={owner} className="flex flex-wrap gap-2">
      <Button disabled={action.disabled} onClick={() => prepare(false)}>
        {arrival ? title : t("m60.desk.print")}
      </Button>
      {!arrival && (
        <Button disabled={action.disabled} onClick={() => prepare(true)}>
          {t("m60.desk.excel")}
        </Button>
      )}
      <ActionResult action={action} />
      {table && (
        <Paper
          printOnly
          sensitive
          format="a4"
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
        >
          <h1>{title}</h1>
          <PaperTables tables={[table]} />
          {arrival && <p className="pt-10">{t("m60.desk.sign")}</p>}
        </Paper>
      )}
    </section>
  );
}
