import { importFields, type ImportJob } from "@nexus/contracts";
import { useText, formatNumber, SOURCE_LOCALE, isPseudoLocale } from "@nexus/i18n";
import { useImportPreview, useMe } from "@nexus/services";
import { Button, Card, Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";

export function encodeFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Read failed"));
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.readAsDataURL(file);
  });
}
const clean = (s: string) => s.toLowerCase().replace(/[ _?-]/g, "");
export function ImportPreview({ job }: { job: ImportJob }) {
  const t = useText();
  const { locale } = useRuntime();
  const online = useOnline();
  const inspect = useImportPreview(job.id);
  const manage = useMe().data?.permissions.includes("m09.import.manage");
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  const [selected, select] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ headers: string[]; totalRows: number } | null>(null);
  const [targets, setTargets] = useState<string[]>([]);
  if (!manage) return null;
  const fields = importFields[job.entity];
  const labels: Record<string, string> = {
    learnerNumber: t("m09.column.learnerNumber"),
    legalName: t("m09.column.legalName"),
    dateOfBirth: t("m09.column.dateOfBirth"),
    admissionDate: t("m09.column.admissionDate"),
    phone: t("m09.column.phone"),
    email: t("m09.column.email"),
    classCode: t("m09.column.classCode"),
    staffEmail: t("m09.column.staffEmail"),
    employeeNumber: t("m09.column.employeeNumber"),
    employmentType: t("m09.column.employmentType"),
    startDate: t("m09.column.startDate"),
    className: t("m09.column.className"),
    programCode: t("m09.column.programCode"),
    academicYear: t("m09.column.academicYear"),
    capacity: t("m09.column.capacity"),
    amountMinor: t("m09.column.amountMinor"),
    invoiceNumber: t("m09.column.invoiceNumber"),
    feeHeadCode: t("m09.column.feeHeadCode"),
    dueOn: t("m09.column.dueOn"),
    currency: t("m09.column.currency"),
    subjectCode: t("m09.column.subjectCode"),
    score: t("m09.column.score"),
  };
  const required = fields.filter((f) => !f.endsWith("?"));
  const chosen = targets.filter(Boolean);
  const valid = chosen.length === new Set(chosen).size && required.every((f) => chosen.includes(f));
  async function send() {
    if (!online || busy || !selected) return;
    setBusy(true);
    fail(false);
    try {
      if (selected.size > 1500000 || selected.name !== job.fileName)
        throw new Error("Invalid file");
      const content = await encodeFile(selected);
      if (preview) {
        await inspect({
          content,
          headers: preview.headers,
          targets: targets.map((n) => n || null),
        });
      } else {
        const result = await inspect({ content });
        setPreview(result);
        setTargets(
          result.headers.map(
            (h) => fields.find((f) => clean(f) === clean(h))?.replace("?", "") ?? "",
          ),
        );
      }
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={t("m09.check.title")}>
      <div className="space-y-4">
        <p>{t("m09.check.help")}</p>
        {job.entity === "enrolment" && <p>{t("m09.check.classes")}</p>}
        {job.entity === "fee_balance" && <p>{t("m09.check.balances")}</p>}
        <Input
          type="file"
          label={t("m09.newDialog.file")}
          accept={"." + job.sourceFormat}
          disabled={busy || !online}
          onChange={(e) => {
            select(e.target.files?.[0] ?? null);
            setPreview(null);
            fail(false);
          }}
        />
        {preview && (
          <>
            <p>
              {t("m09.job.totalRows")} ·{" "}
              {formatNumber(preview.totalRows, isPseudoLocale(locale) ? SOURCE_LOCALE : locale)}
            </p>
            <p className="break-words">
              {t("m09.check.requiredFields")} {required.map((f) => labels[f]).join(", ")}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {preview.headers.map((header, i) => (
                <Select
                  key={header}
                  label={header}
                  disabled={busy}
                  value={targets[i] ?? ""}
                  options={[
                    { value: "", label: t("m09.job.skippedColumn") },
                    ...fields.map((f) => ({
                      value: f.replace("?", ""),
                      label: labels[f.replace("?", "")]!,
                    })),
                  ]}
                  onChange={(e) =>
                    setTargets(targets.map((v, j) => (i === j ? e.target.value : v)))
                  }
                />
              ))}
            </div>
            {!valid && <p role="status">{t("m09.check.match")}</p>}
          </>
        )}
        {failed && <p role="alert">{t("m09.check.failed")}</p>}
        <Button
          loading={busy}
          disabled={!online || !selected || busy || (!!preview && !valid)}
          onClick={() => void send()}
        >
          {t(preview ? "m09.check.run" : "m09.check.inspect")}
        </Button>
      </div>
    </Card>
  );
}
