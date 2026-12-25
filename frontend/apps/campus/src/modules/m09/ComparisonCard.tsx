import type { ImportClassTotals } from "@nexus/contracts";
import { formatMoney, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCalendars, useImportComparison, useLocaleSettings, useMe } from "@nexus/services";
import { Badge, Button, Card, Input, Select, Skeleton } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { majorToMinor } from "../m18/PaymentsTab";
import { fieldOf, readOldTotals, textOf, type OldTotals } from "./oldTotals";

const LEARNERS = "learners";
const NOBODY: ImportClassTotals = {
  classGroupId: null,
  code: null,
  name: null,
  learners: 0,
  balances: [],
};

/** Class sizes and open balances beside those of the old system (NEX-809). The old totals are never sent. */
export function ComparisonCard({ online }: { readonly online: boolean }) {
  const t = useText();
  const { locale } = useRuntime();
  const local = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const me = useMe();
  const staff = me.data?.roleProfiles.find(
    (row) => row.kind === "staff" && row.status === "active",
  );
  const institutionId = staff?.institutionId ?? null;
  const years = useCalendars(institutionId);
  const settings = useLocaleSettings(institutionId);
  const [yearId, setYearId] = useState<string | null>(null);
  const [old, setOld] = useState<OldTotals>({});
  const [unknown, setUnknown] = useState<readonly string[]>([]);
  const [badFile, setBadFile] = useState(false);
  const comparison = useImportComparison(online ? yearId : null);
  if (institutionId === null) return null;

  const data = online ? comparison.data : undefined;
  const listed = data?.classes ?? [];
  const withoutClass = Object.keys(old).some((key) => key.startsWith("|"));
  const classes =
    withoutClass && !listed.some((row) => row.classGroupId === null) ? [...listed, NOBODY] : listed;
  const currencies = [
    ...new Set([
      ...(settings.data ? [settings.data.currency] : []),
      ...listed.flatMap((row) => row.balances.map((item) => item.currency)),
      ...Object.keys(old).flatMap((key) => (key.endsWith(LEARNERS) ? [] : key.split("|").slice(1))),
    ]),
  ].sort();

  const fieldsOf = (row: ImportClassTotals) =>
    [LEARNERS, ...(data?.balancesShown ? currencies : [])].map((what) => {
      const counts = what === LEARNERS;
      const now = counts
        ? row.learners
        : (row.balances.find((item) => item.currency === what)?.amount ?? 0);
      const key = fieldOf(row.classGroupId, what);
      const typed = (old[key] ?? "").trim();
      const before =
        typed === ""
          ? null
          : !counts
            ? majorToMinor(typed, what)
            : /^\d{1,7}$/.test(typed)
              ? Number(typed)
              : Number.NaN;
      return { what, counts, now, key, before, wrong: before !== null && before !== now };
    });
  const rows = classes.map((row) => ({ row, fields: fieldsOf(row) }));
  const all = rows.flatMap((item) => item.fields);
  const compared = all.filter((field) => field.before !== null).length;
  const different = all.filter((field) => field.wrong).length;
  const show = (value: number, what: string) =>
    what === LEARNERS ? formatNumber(value, local) : formatMoney(value, what, local);

  function forget() {
    setOld({});
    setUnknown([]);
    setBadFile(false);
  }

  async function readFile(file: File | undefined) {
    if (!file || !data) return;
    const text = file.size > 1_000_000 ? null : await textOf(file).catch(() => null);
    const read = text === null ? null : readOldTotals(text, data.classes);
    setBadFile(read === null);
    setUnknown(read?.unknown ?? []);
    if (read) setOld(read.totals);
  }

  return (
    <Card title={t("m09.compare.title")}>
      <div className="space-y-4">
        <p className="text-body text-text-secondary">{t("m09.compare.intro")}</p>
        <Select
          label={t("m09.column.academicYear")}
          disabled={!online}
          value={yearId ?? ""}
          options={[
            { value: "", label: t("m09.compare.pickYear") },
            ...(years.data?.items ?? []).map((row) => ({ value: row.id, label: row.academicYear })),
          ]}
          onChange={(event) => {
            setYearId(event.target.value || null);
            forget();
          }}
        />
        {!online && <p role="status">{t("m09.compare.offline")}</p>}
        {online && yearId !== null && comparison.isPending && <Skeleton className="h-24 w-full" />}
        {online && comparison.isError && (
          <div role="alert" className="space-y-2">
            <p>{t("m09.compare.error")}</p>
            <Button variant="secondary" onClick={() => void comparison.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        )}
        {data && (
          <>
            <Input
              type="file"
              accept=".csv"
              label={t("m09.compare.file")}
              description={t("m09.compare.fileHelp")}
              error={badFile ? t("m09.compare.fileWrong") : undefined}
              onChange={(event) => void readFile(event.target.files?.[0])}
            />
            {unknown.length > 0 && (
              <p role="alert" className="break-words">
                {t("m09.compare.unknown", { codes: unknown.join(", ") })}
              </p>
            )}
            {!data.balancesShown && <p>{t("m09.compare.noBalances")}</p>}
            <p role="status" className="font-semibold">
              {compared === 0
                ? t("m09.compare.nothing")
                : different === 0 && unknown.length === 0
                  ? t("m09.compare.agree", { compared, all: all.length })
                  : t("m09.compare.differences", { count: different, compared })}
            </p>
            {classes.length === 0 && <p>{t("m09.compare.noClasses")}</p>}
            {rows.map(({ row, fields }) => (
              <fieldset
                key={row.classGroupId ?? ""}
                className="grid gap-3 rounded-md border border-border-default p-3 sm:grid-cols-2"
              >
                <legend className="px-1 text-body font-semibold break-words">
                  {row.code === null ? t("m09.compare.withoutClass") : `${row.code} — ${row.name}`}{" "}
                  {fields.some((field) => field.wrong) && (
                    <Badge tone="danger">{t("m09.compare.differs")}</Badge>
                  )}
                </legend>
                {fields.map(({ what, counts, now, key, before, wrong }) => (
                  <Input
                    key={key}
                    numeric
                    inputMode={counts ? "numeric" : "decimal"}
                    label={
                      counts
                        ? t("m09.compare.oldLearners")
                        : t("m09.compare.oldBalance", { currency: what })
                    }
                    description={t("m09.compare.now", { value: show(now, what) })}
                    value={old[key] ?? ""}
                    error={
                      !wrong
                        ? undefined
                        : Number.isNaN(before)
                          ? t("m09.compare.wrongNumber")
                          : t(before! > now ? "m09.compare.fewer" : "m09.compare.more", {
                              value: show(Math.abs(before! - now), what),
                            })
                    }
                    onChange={(event) => setOld({ ...old, [key]: event.target.value })}
                  />
                ))}
              </fieldset>
            ))}
          </>
        )}
      </div>
    </Card>
  );
}
