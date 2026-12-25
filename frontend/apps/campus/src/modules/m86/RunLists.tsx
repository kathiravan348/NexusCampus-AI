import type { RunList, RunListInput } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useRunListPrint } from "@nexus/services";
import { Button, Paper, printPaper } from "@nexus/ui-core";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { PaperTables } from "../../app/PaperTables";
import { useRuntime } from "../../app/TenantRuntime";
import { downloadXlsx } from "../../app/xlsx";
import "./papers.css";

type Kind = RunListInput["kind"];

interface Props {
  readonly runId: string;
  /** One class, or "" for the whole run. */
  readonly classGroupId: string;
  readonly isDryRun: boolean;
}

/** The promotion and the detention list, printed (or as PDF) or as Excel, one page per class (NEX-816). */
export function RunLists({ runId, classGroupId, isDryRun }: Props) {
  const t = useText();
  const runtime = useRuntime();
  const locale = isPseudoLocale(runtime.locale) ? SOURCE_LOCALE : runtime.locale;
  const action = useOnlineAction();
  const prepare = useRunListPrint(runId);
  const owner = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<{ readonly kind: Kind; readonly list: RunList }>();
  const head = [
    t("m22.print.number"),
    t("term.learner"),
    t("m86.decision.action"),
    t("m86.change.target"),
  ];
  const cells = (row: RunList["rows"][number]) => [
    row.learnerNumber,
    row.name,
    t(`m86.action.${row.action}`),
    row.toClass,
  ];

  async function make(kind: Kind, output: "print" | "xlsx") {
    await action.run(async () => {
      try {
        const list = await prepare.mutateAsync({ kind, classGroupId: classGroupId || null });
        if (!owner.current) return;
        if (output === "xlsx") {
          downloadXlsx(`${kind}-list`, [
            [t("term.class"), ...head],
            ...list.rows.map((row) => [row.fromClass, ...cells(row)]),
          ]);
          return;
        }
        flushSync(() => setCopy({ kind, list }));
        await printPaper(owner.current);
      } finally {
        prepare.reset();
        setCopy(undefined);
      }
    }, "m22.print.done");
  }

  const classes = [...new Set(copy?.list.rows.map((row) => row.fromClass))];
  return (
    <div ref={owner} className="space-y-2">
      {(["promotion", "detention"] as const).map((kind) => (
        <div
          key={kind}
          role="group"
          aria-label={t(`m86.list.${kind}`)}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="min-w-40 text-body font-semibold">{t(`m86.list.${kind}`)}</span>
          {(["print", "xlsx"] as const).map((output) => (
            <Button
              key={output}
              size="sm"
              variant="secondary"
              disabled={action.disabled}
              onClick={() => void make(kind, output)}
            >
              {t(output === "print" ? "m22.print.print" : "m22.print.excel")}
            </Button>
          ))}
        </div>
      ))}
      <ActionResult action={action} />
      {copy && (
        <Paper
          printOnly
          sensitive
          draft={isDryRun}
          format="a4"
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          locale={runtime.locale}
          className="run-list-paper"
        >
          {classes.length === 0 && (
            <section>
              <h1 className="text-page-title">{t(`m86.list.${copy.kind}`)}</h1>
              <p>{t("m86.list.empty")}</p>
            </section>
          )}
          {classes.map((name) => (
            <section key={name} className="space-y-2">
              <h1 className="text-page-title">{t(`m86.list.${copy.kind}`)}</h1>
              <p>
                <strong>{name}</strong> ·{" "}
                {formatDate(new Date(), { locale, timeZone: runtime.timeZone })}
              </p>
              <PaperTables
                tables={[
                  { head, rows: copy.list.rows.filter((row) => row.fromClass === name).map(cells) },
                ]}
              />
              <p className="pt-10">{t("m22.print.signature")}: </p>
            </section>
          ))}
        </Paper>
      )}
    </div>
  );
}
