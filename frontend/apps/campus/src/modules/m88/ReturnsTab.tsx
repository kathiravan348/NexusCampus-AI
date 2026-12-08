import type { StatutoryReturnRun } from "@nexus/contracts";
import { formatDateTime, formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useStatutoryReturnIssues,
  useStatutoryReturnPacks,
  useStatutoryReturnRun,
  useStatutoryReturnRuns,
  useTenant,
} from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useRef, useState, type RefObject } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ReturnActions, StartReturnAction } from "./ReturnActions";

const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function ReturnsTab({ online }: { readonly online: boolean }) {
  const t = useText();
  const { timeZone } = useRuntime();
  const date = useCalendarDate();
  const tenant = useTenant();
  const packs = useStatutoryReturnPacks();
  const runs = useStatutoryReturnRuns();
  const [selected, setSelected] = useState<string | null>(null);
  const packNames = new Map(packs.data?.items.map((pack) => [pack.id, pack.name]));
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short" }).format();
  const effective = (packs.data?.items ?? []).filter(
    (pack) =>
      pack.effectiveFrom <= today && (pack.effectiveTo === null || pack.effectiveTo >= today),
  );
  const institutions = (tenant.data?.institutions ?? []).filter((institution) =>
    effective.some((pack) => pack.institutionTypes.includes(institution.type)),
  );

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m88.pack.title")}</h2>
        {!packs.data ? (
          <TimeQueryState query={packs} />
        ) : packs.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m88.pack.title")} className="space-y-2">
            {packs.data.items.map((pack) => (
              <li key={pack.id} className={card}>
                <h3 className="font-semibold">{pack.name}</h3>
                {pack.demo && <Badge>{t("m88.pack.demo")}</Badge>}
                <p>{t("m88.pack.authority", { name: pack.authority })}</p>
                <p>{t("m88.pack.institutionTypes")}</p>
                <ul className="list-disc ps-5">
                  {pack.institutionTypes.map((type) => (
                    <li key={type}>{t(`m01.type.${camel(type)}`)}</li>
                  ))}
                </ul>
                <p>{t("m88.pack.effectiveFrom", { date: date(pack.effectiveFrom) })}</p>
                {pack.effectiveTo && (
                  <p>{t("m88.pack.effectiveTo", { date: date(pack.effectiveTo) })}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-section-title font-semibold">{t("m88.run.title")}</h2>
        <StartReturnAction packs={effective} institutions={institutions} online={online} />
        {!runs.data ? (
          <TimeQueryState query={runs} />
        ) : runs.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m88.run.title")} className="space-y-2">
            {runs.data.items.map((run) => (
              <ReturnRun
                key={run.id}
                run={run}
                packName={packNames.get(run.packId) ?? t("m88.run.packUnavailable")}
                expanded={selected === run.id}
                toggle={() => setSelected(selected === run.id ? null : run.id)}
                online={online}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ReturnRun({
  run,
  packName,
  expanded,
  toggle,
  online,
}: {
  readonly run: StatutoryReturnRun;
  readonly packName: string;
  readonly expanded: boolean;
  readonly toggle: () => void;
  readonly online: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const heading = useRef<HTMLHeadingElement>(null);
  const detailsId = useId();
  return (
    <li className={card}>
      <h3 ref={heading} tabIndex={-1} className="font-semibold">
        {packName}
      </h3>
      <p>{t("m88.run.periodValue", { period: run.periodLabel })}</p>
      <Badge>{t(`m88.run.status.${camel(run.status)}`)}</Badge>
      <p>
        {t("m88.run.counts", {
          errors: formatNumber(run.errorCount, safeLocale),
          warnings: formatNumber(run.warningCount, safeLocale),
        })}
      </p>
      {run.submittedAt && (
        <p>
          {t("m88.run.submittedAt", {
            date: formatDateTime(run.submittedAt, { locale: safeLocale, timeZone }),
          })}
        </p>
      )}
      <Button
        className="min-h-11"
        variant="secondary"
        aria-expanded={expanded}
        aria-controls={expanded ? detailsId : undefined}
        onClick={toggle}
      >
        {t(expanded ? "m88.detail.hide" : "m88.detail.view")}
      </Button>
      {expanded && (
        <div id={detailsId} className="space-y-3 border-t border-border-default pt-3">
          <ReturnRunDetail runId={run.id} online={online} focusTarget={heading} />
        </div>
      )}
    </li>
  );
}

function ReturnRunDetail({
  runId,
  online,
  focusTarget,
}: {
  readonly runId: string;
  readonly online: boolean;
  readonly focusTarget: RefObject<HTMLElement>;
}) {
  const t = useText();
  const run = useStatutoryReturnRun(runId);
  const issues = useStatutoryReturnIssues(runId);
  if (!run.data) return <TimeQueryState query={run} />;

  return (
    <>
      <h4 className="font-semibold">{t("m88.issue.title")}</h4>
      {!issues.data ? (
        <TimeQueryState query={issues} />
      ) : issues.data.items.length === 0 ? (
        <EmptyState title={t("m88.issue.empty")} />
      ) : (
        <ul aria-label={t("m88.issue.title")} className="space-y-2">
          {issues.data.items.map((issue) => (
            <li key={issue.id} className={card}>
              <Badge tone={issue.severity === "error" ? "danger" : "warning"}>
                {t(`m88.issue.severity.${camel(issue.severity)}`)}
              </Badge>
              <p>{t(`m88.issue.kind.${camel(issue.kind)}`)}</p>
              <p>{t("m88.issue.field", { field: issue.fieldKey })}</p>
              {issue.recordRef && (
                <p>
                  {t("m88.issue.record", {
                    entity: t(`m88.entity.kind.${camel(issue.recordRef.entity)}`),
                  })}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      <ReturnActions run={run.data} online={online} focusTarget={focusTarget} />
    </>
  );
}
