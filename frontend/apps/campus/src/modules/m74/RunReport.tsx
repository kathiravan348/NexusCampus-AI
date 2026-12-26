import {
  comparedDays,
  ReportPeriodSchema,
  type DashboardTile,
  type ReportAnalysis,
  type ReportPeriod,
} from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useAnalyseReport, useMe, useReportDefinitions } from "@nexus/services";
import { Button, Checkbox, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { ReportRows } from "./ReportRows";
import { ResultTable, type OpenedLine } from "./ResultTable";

const PERIOD_KEY = {
  day: "m74.view.day",
  week: "m74.view.week",
  month: "m74.view.month",
} as const satisfies Record<ReportPeriod, string>;

/**
 * Runs one report and shows its rows (D263). Nothing runs by itself: each run is recorded. The rows live in this
 * component only and are gone when it closes. A report with dates can put them together, one with a first and a last
 * day can be compared with the days before, and a number opens the rows behind it (NEX-859).
 */
export function RunReport({
  id,
  name,
  chart = "table",
}: {
  readonly id: string;
  readonly name: string;
  /** Drawn above the table when it shows the result rightly. */
  readonly chart?: DashboardTile["chart"];
}) {
  const t = useText();
  const me = useMe();
  const action = useOnlineAction();
  const analyse = useAnalyseReport();
  const reports = useReportDefinitions();
  const report = reports.data?.items.find((row) => row.id === id);
  const [by, setBy] = useState<ReportPeriod>("day");
  const [compare, setCompare] = useState(false);
  const [result, setResult] = useState<ReportAnalysis>();
  const [line, setLine] = useState<OpenedLine>();
  if (!me.data?.permissions.includes("m74.reports.run")) return null;
  const clear = () => {
    setResult(undefined);
    setLine(undefined);
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-3">
        {report?.groupBy.includes("date") && (
          <Select
            label={t("m74.view.by")}
            options={ReportPeriodSchema.options.map((value) => ({
              value,
              label: t(PERIOD_KEY[value]),
            }))}
            value={by}
            disabled={action.busy}
            onChange={(event) => {
              clear();
              setBy(ReportPeriodSchema.catch("day").parse(event.target.value));
            }}
          />
        )}
        {report && comparedDays(report) !== null && (
          <Checkbox
            label={t("m74.view.compare")}
            checked={compare}
            disabled={action.busy}
            onCheckedChange={(checked) => {
              clear();
              setCompare(checked === true);
            }}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          disabled={action.disabled}
          onClick={() =>
            void action.run(async () => {
              clear();
              setResult(await analyse.mutateAsync({ id, input: { by, compare } }));
            }, "m74.result.ready")
          }
        >
          {t(action.busy ? "m74.result.running" : "m74.result.show")}
        </Button>
        {result && (
          <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={clear}>
            {t("m74.result.hide")}
          </Button>
        )}
      </div>
      <ActionResult action={action} />
      {result && (
        <ResultTable
          result={result}
          view={result}
          name={name}
          chart={chart}
          {...(result.columns.some(({ fn }) => fn !== null) ? { onOpen: setLine } : {})}
        />
      )}
      {result && line && (
        <ReportRows
          key={JSON.stringify(line.keys)}
          id={id}
          by={result.by}
          line={line}
          onClose={() => setLine(undefined)}
        />
      )}
    </div>
  );
}
