import {
  hasReportFile,
  REPORT_FILE_DAYS,
  ReportExportInputSchema,
  type ReportExportInput,
  type ReportRun,
  type ReportResult,
} from "@nexus/contracts";
import { formatNumber, useText } from "@nexus/i18n";
import { usePrintReport, useExportReport, useMe, useReportFileLink } from "@nexus/services";
import { Button, Select, Paper, printPaper } from "@nexus/ui-core";
import { useState, useRef } from "react";
import { flushSync } from "react-dom";
import { useRuntime } from "../../app/TenantRuntime";
import { ResultTable } from "./ResultTable";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useFormatLocale } from "./shared";

const FORMATS = ReportExportInputSchema.shape.format.options;

function useMayExport(): boolean {
  return useMe().data?.permissions.includes("m74.reports.export") ?? false;
}

/** Makes a file of one report, after asking: a file leaves the app (D264). */
export function ExportReport({
  id,
  name,
  personal,
}: {
  readonly id: string;
  readonly name: string;
  readonly personal: boolean;
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const action = useOnlineAction();
  const make = useExportReport();
  const [format, setFormat] = useState<ReportExportInput["format"] | "print">("csv");
  const print = usePrintReport();
  const mayPrint = useMe().data?.permissions.includes("m74.reports.run");
  const owner = useRef<HTMLDivElement>(null);
  const [paper, setPaper] = useState<ReportResult>();
  const [limit, setLimit] = useState(false);
  const runtime = useRuntime();
  async function prepare() {
    try {
      const fresh = await print.mutateAsync(id);
      if (!owner.current) return;
      if ((fresh.run.rowCount ?? fresh.rows.length) > fresh.rows.length) {
        setLimit(true);
        return;
      }
      flushSync(() => setPaper(fresh));
      await printPaper(owner.current);
    } finally {
      print.reset();
      setPaper(undefined);
    }
  }
  if (!useMayExport()) return null;
  return (
    <div className="space-y-2" ref={owner}>
      <ConfirmButton
        onOpen={() => {
          setLimit(false);
          setFormat("csv");
        }}
        action={action}
        label={t("m74.export.make")}
        title={t(format === "print" ? "m74.export.printTitle" : "m74.export.title")}
        confirmLabel={t(format === "print" ? "m74.export.print" : "m74.export.make")}
        description={
          format === "print"
            ? t("m74.export.printBody")
            : t("m74.export.body", { days: formatNumber(REPORT_FILE_DAYS, locale) })
        }
        onConfirm={() =>
          format === "print"
            ? action.run(prepare, "m74.export.printed")
            : action.run(() => make.mutateAsync({ id, input: { format } }), "m74.export.done")
        }
      >
        <div className="space-y-3">
          <Select
            label={t("m74.export.format")}
            options={[
              ...FORMATS.map((value) => ({ value, label: value.toUpperCase() })),
              ...(mayPrint ? [{ value: "print", label: t("m74.export.print") }] : []),
            ]}
            value={format}
            onChange={(event) =>
              setFormat(
                event.target.value === "print" && mayPrint
                  ? "print"
                  : (FORMATS.find((value) => value === event.target.value) ?? "csv"),
              )
            }
          />
          {personal && <p className="text-warning-text">{t("m74.export.personal")}</p>}
        </div>
      </ConfirmButton>
      {limit ? <p role="alert">{t("m74.export.printLimit")}</p> : <ActionResult action={action} />}
      {paper && mayPrint && (
        <Paper
          format="a4"
          locale={runtime.locale}
          heading={runtime.tenantName}
          logoUrl={runtime.logoUrl}
          printOnly
          sensitive
        >
          <h1 className="text-page-title">{name}</h1>
          <ResultTable result={paper} name={name} chart="table" />
        </Paper>
      )}
    </div>
  );
}

/** Opens the file of the viewer's own export through a link that works for a few minutes and is not kept. */
export function ReportFileButton({ run }: { readonly run: ReportRun }) {
  const t = useText();
  const action = useOnlineAction();
  const link = useReportFileLink();
  const [now] = useState(() => Date.now());
  const mayExport = useMayExport();
  if (run.fileId === null || !mayExport) return null;
  if (!hasReportFile(run, now)) {
    return <p className="text-body-sm text-text-secondary">{t("m74.export.gone")}</p>;
  }
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        disabled={action.disabled}
        onClick={() =>
          void action.run(async () => {
            const { url } = await link.mutateAsync(run.id);
            window.open(url, "_blank", "noopener");
          }, "m74.export.opened")
        }
      >
        {t("m74.export.open")}
      </Button>
      <ActionResult action={action} />
    </div>
  );
}
