import {
  hasReportFile,
  REPORT_FILE_DAYS,
  ReportExportInputSchema,
  type ReportExportInput,
  type ReportRun,
} from "@nexus/contracts";
import { formatNumber, useText } from "@nexus/i18n";
import { useExportReport, useMe, useReportFileLink } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useFormatLocale } from "./shared";

const FORMATS = ReportExportInputSchema.shape.format.options;

function useMayExport(): boolean {
  return useMe().data?.permissions.includes("m74.reports.export") ?? false;
}

/** Makes a file of one report, after asking: a file leaves the app (D264). */
export function ExportReport({
  id,
  personal,
}: {
  readonly id: string;
  readonly personal: boolean;
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const action = useOnlineAction();
  const make = useExportReport();
  const [format, setFormat] = useState<ReportExportInput["format"]>("csv");
  if (!useMayExport()) return null;
  return (
    <div className="space-y-2">
      <ConfirmButton
        action={action}
        label={t("m74.export.make")}
        title={t("m74.export.title")}
        description={t("m74.export.body", { days: formatNumber(REPORT_FILE_DAYS, locale) })}
        onConfirm={() =>
          action.run(() => make.mutateAsync({ id, input: { format } }), "m74.export.done")
        }
      >
        <div className="space-y-3">
          <Select
            label={t("m74.export.format")}
            options={FORMATS.map((value) => ({ value, label: value.toUpperCase() }))}
            value={format}
            onChange={(event) =>
              setFormat(FORMATS.find((value) => value === event.target.value) ?? "csv")
            }
          />
          {personal && <p className="text-warning-text">{t("m74.export.personal")}</p>}
        </div>
      </ConfirmButton>
      <ActionResult action={action} />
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
