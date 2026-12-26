import type { ReportPeriod, ReportResult } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useReportDatasets, useReportRows } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { ResultTable, type OpenedLine } from "./ResultTable";

/** The rows behind one line of a report. Opening them is recorded; they are gone when this closes. */
export function ReportRows({
  id,
  by,
  line,
  onClose,
}: {
  readonly id: string;
  readonly by: ReportPeriod;
  readonly line: OpenedLine;
  readonly onClose: () => void;
}) {
  const t = useText();
  const action = useOnlineAction();
  const open = useReportRows();
  const datasets = useReportDatasets();
  const [result, setResult] = useState<ReportResult>();
  const heading = useRef<HTMLHeadingElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    heading.current?.focus();
    void action.run(async () => {
      setResult(await open.mutateAsync({ id, input: { by, keys: line.keys } }));
    }, "m74.result.ready");
  }, [action, by, id, line, open]);
  const personal = new Set(
    datasets.data?.items.flatMap(({ fields }) =>
      fields.filter(({ sensitivity }) => sensitivity !== "public").map(({ key }) => key),
    ),
  );
  const title = t("m74.rows.title", { line: line.name });
  return (
    <section className="space-y-2 rounded-md border border-border-default p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 ref={heading} tabIndex={-1} className="font-semibold text-text-primary">
          {title}
        </h4>
        {result?.columns.some(({ field }) => personal.has(field)) && (
          <Badge tone="warning">{t("m74.report.personal")}</Badge>
        )}
      </div>
      {action.busy && <p role="status">{t("m74.result.running")}</p>}
      <ActionResult action={action} />
      {result && <ResultTable result={result} name={title} chart="table" />}
      <Button type="button" variant="secondary" size="sm" className="min-h-11" onClick={onClose}>
        {t("m74.rows.close")}
      </Button>
    </section>
  );
}
