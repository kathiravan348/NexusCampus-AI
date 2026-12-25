import { useState } from "react";
import type { ImportApplyResult, ImportJob } from "@nexus/contracts";
import { useImportApply, useMe } from "@nexus/services";
import {
  useText,
  formatNumber,
  isKnownMessageKey,
  isPseudoLocale,
  SOURCE_LOCALE,
} from "@nexus/i18n";
import { Button, Card, Input } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { useOnline } from "../../app/RouteGuard";
import { encodeFile } from "./ImportPreview";

export function rejectedCsv(rows: ImportApplyResult["rejected"]) {
  const headers = Object.keys(rows[0] ?? {});
  const quote = (s: string) => {
    const safe =
      /^[\s\uFEFF]*[=+@\-＝＋＠－]/u.test(s) && !/^\+[1-9]\d{6,14}$/.test(s) ? "'" + s : s;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return [headers, ...rows.map((row) => headers.map((h) => row[h] ?? ""))]
    .map((r) => r.map(quote).join(","))
    .join("\r\n");
}

function download(rows: ImportApplyResult["rejected"]) {
  const url = URL.createObjectURL(
    new Blob([rejectedCsv(rows)], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "retry.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const rights = {
  enrolment: "m15.structure.manage",
  staff: "m47.staff.manage",
  learner: "m13.learner.manage",
  guardian: "m14.family.manage",
  fee_balance: "m18.fees.manage",
} as const;

export function ImportApply({ job }: { job: ImportJob }) {
  const t = useText();
  const apply = useImportApply(job.id);
  const permissions = useMe().data?.permissions;
  const online = useOnline();
  const { locale } = useRuntime();
  const number = (n: number) => formatNumber(n, isPseudoLocale(locale) ? SOURCE_LOCALE : locale);
  const [file, select] = useState<File>();
  const [report, show] = useState<ImportApplyResult>();
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  if (
    job.entity === "mark" ||
    !permissions?.includes("m09.import.manage") ||
    !permissions.includes(rights[job.entity])
  )
    return null;
  async function run() {
    if (!file || busy || !online) return;
    setBusy(true);
    fail(false);
    try {
      if (file.size > 1500000 || file.name !== job.fileName) throw new Error("Invalid file");
      const content = await encodeFile(file);
      const result = await apply(report ? { content, accept: report.accepted } : { content });
      if (!report) show(result);
    } catch {
      fail(true);
      show(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={t("m09.check.verify")}>
      <div className="space-y-3">
        <p>{t("m09.check.order")}</p>
        <Input
          type="file"
          label={t("m09.newDialog.file")}
          disabled={busy || !online}
          accept={"." + job.sourceFormat}
          onChange={(e) => {
            select(e.target.files?.[0]);
            show(undefined);
            fail(false);
          }}
        />
        {report && (
          <>
            <p role="status">
              {t("m09.job.validRows")} · {number(report.accepted.length)} / {t("m09.job.errorRows")}{" "}
              · {number(report.issues.length)}
            </p>
            {report.issues.length > 0 && (
              <>
                <div
                  role="region"
                  aria-label={t("m09.job.errorRows")}
                  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard access for scrollable list
                  tabIndex={0}
                  className="max-h-48 overflow-auto"
                >
                  <ul>
                    {report.issues.map((i) => (
                      <li key={i.rowNumber}>
                        {t("m09.job.issueRow", { row: number(i.rowNumber) })} ·{" "}
                        {isKnownMessageKey(i.messageKey) ? t(i.messageKey) : t("m09.check.invalid")}
                      </li>
                    ))}
                  </ul>
                </div>
                <p>{t("m09.check.retry")}</p>
                <Button
                  variant="secondary"
                  disabled={!online || busy}
                  onClick={() => download(report.rejected)}
                >
                  {t("m09.check.rejects")}
                </Button>
              </>
            )}
          </>
        )}
        {failed && <p role="alert">{t("m09.check.failed")}</p>}
        <Button
          loading={busy}
          disabled={!online || busy || !file || report?.accepted.length === 0}
          onClick={() => void run()}
        >
          {t(report ? "m09.check.save" : "m09.check.verify")}
        </Button>
      </div>
    </Card>
  );
}
