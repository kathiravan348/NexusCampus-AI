import {
  PAGE_SIZE_DEFAULT,
  ResearchProjectSchema,
  ResearchGrantSchema,
  ResearchBudgetLineSchema,
  ResearchPublicationSchema,
  type Page,
  pageSchema,
  type ResearchGrant,
} from "@nexus/contracts";
import { formatDateTime, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import {
  useResearchProject,
  queryKeys,
  type KeyScope,
  type Parser,
  useScopedQuery,
} from "@nexus/services";
import { Badge, Button, EmptyState, DataTablePagination } from "@nexus/ui-core";
import { useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { GrantActions } from "./GrantActions";
import { ProjectActions } from "./ProjectActions";

const projectPage = pageSchema(ResearchProjectSchema);
const grantPage = pageSchema(ResearchGrantSchema);
const budgetPage = pageSchema(ResearchBudgetLineSchema);
const publicationPage = pageSchema(ResearchPublicationSchema);

function useList<T>(
  key: (scope: KeyScope) => readonly unknown[],
  path: string,
  schema: Parser<Page<T>>,
  filters: Readonly<Record<string, string>> = {},
) {
  const [page, setPage] = useState(1);
  const query = useScopedQuery(
    (scope) => [...key(scope), page],
    (client, signal) =>
      client.get(path, schema, { ...filters, page, pageSize: PAGE_SIZE_DEFAULT }, { signal }),
  );
  return { ...query, setPage };
}

function ResearchPagination({
  data,
  onPageChange,
}: {
  readonly data: Page<unknown> | undefined;
  readonly onPageChange: (page: number) => void;
}) {
  if (!data || data.total <= data.pageSize) return null;
  return (
    <div className="[&_button]:min-h-11 [&_button]:min-w-11">
      <DataTablePagination
        page={data.page}
        pageSize={data.pageSize}
        total={data.total}
        onPageChange={onPageChange}
      />
    </div>
  );
}
const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";
type Access = { readonly online: boolean; readonly canManage: boolean };

export function ProjectsTab({ online, canManage }: Access) {
  const t = useText();
  const date = useCalendarDate();
  const projects = useList(queryKeys.m71.researchProjects, "/research-projects", projectPage);
  const [selected, setSelected] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const detailId = useId();
  return (
    <section className="space-y-4">
      <h2 ref={heading} tabIndex={-1} className="text-section-title font-semibold">
        {t("m71.tab.projects")}
      </h2>
      {canManage && <ProjectActions online={online} focusTarget={heading} />}
      {!projects.data ? (
        <TimeQueryState query={projects} />
      ) : projects.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m71.tab.projects")} className="space-y-2">
          {projects.data.items.map((project) => {
            const expanded = project.id === selected;
            return (
              <li key={project.id} className={card}>
                <h3 className="font-semibold">{project.title}</h3>
                <p>{project.code}</p>
                <Badge>{t(`m71.projectStatus.${camel(project.status)}`)}</Badge>
                <p>{t("m71.project.startDate", { date: date(project.startOn) })}</p>
                {project.endOn && <p>{t("m71.project.endDate", { date: date(project.endOn) })}</p>}
                <Button
                  className="min-h-11"
                  variant="secondary"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelected(expanded ? null : project.id)}
                >
                  {t(expanded ? "m71.project.close" : "m71.project.details")}
                </Button>
                {expanded && (
                  <div id={detailId}>
                    <ProjectDetail
                      key={project.id}
                      id={project.id}
                      online={online}
                      canManage={canManage}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <ResearchPagination
        data={projects.data}
        onPageChange={(next) => {
          setSelected(null);
          projects.setPage(next);
        }}
      />
    </section>
  );
}

function ProjectDetail({ id, canManage, online }: Access & { readonly id: string }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const project = useResearchProject(id);
  const grants = useList(
    (scope) => queryKeys.m71.researchGrants(scope, id),
    "/research-grants",
    grantPage,
    { projectId: id },
  );
  const publications = useList(
    (scope) => queryKeys.m71.researchPublications(scope, id),
    "/research-publications",
    publicationPage,
    { projectId: id },
  );
  const staffName = useM49StaffName();
  const heading = useRef<HTMLHeadingElement>(null);
  const row = project.data;
  if (!row) return <TimeQueryState query={project} />;

  return (
    <div className="space-y-4 border-t border-border-default pt-3">
      <section className="space-y-2">
        <h4 ref={heading} tabIndex={-1} className="font-semibold">
          {t("m71.project.team")}
        </h4>
        {row.summary && <p>{row.summary}</p>}
        <ul aria-label={t("m71.project.team")} className="space-y-1">
          {row.team.map((member, index) => (
            <li key={member.staffProfileId} className="flex flex-wrap items-center gap-2">
              <span>{staffName(member.staffProfileId, index)}</span>
              <Badge>{t(`m71.teamRole.${camel(member.role)}`)}</Badge>
            </li>
          ))}
        </ul>
        <p>{t("m71.project.learnerCount", { count: row.learnerIds.length })}</p>
        {canManage && <ProjectActions project={row} online={online} focusTarget={heading} />}
      </section>
      <section className="space-y-2">
        <h4 className="font-semibold">{t("m71.grant.title")}</h4>
        {canManage && <GrantActions project={row} online={online} focusTarget={heading} />}
        {!grants.data ? (
          <TimeQueryState query={grants} />
        ) : grants.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m71.grant.title")} className="space-y-2">
            {grants.data.items.map((grant) => (
              <li key={grant.id} className={card}>
                <h5 className="font-semibold">{grant.sponsorName}</h5>
                <Badge>{t(`m71.grantStatus.${camel(grant.status)}`)}</Badge>
                <p>
                  {t("m71.grant.requestedDisplay", {
                    amount: formatMoney(grant.requestedAmount, grant.currency, safe),
                  })}
                </p>
                {grant.awardedAmount !== null && (
                  <p>
                    {t("m71.grant.awardedDisplay", {
                      amount: formatMoney(grant.awardedAmount, grant.currency, safe),
                    })}
                  </p>
                )}
                {grant.submittedAt && (
                  <p>
                    {t("m71.common.submittedAt", {
                      date: formatDateTime(grant.submittedAt, { locale: safe, timeZone }),
                    })}
                  </p>
                )}
                {canManage && (
                  <>
                    <GrantActions
                      project={row}
                      grant={grant}
                      online={online}
                      focusTarget={heading}
                    />
                    <BudgetLines grant={grant} />
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        <ResearchPagination data={grants.data} onPageChange={grants.setPage} />
      </section>
      <section className="space-y-2">
        <h4 className="font-semibold">{t("m71.publication.title")}</h4>
        {!publications.data ? (
          <TimeQueryState query={publications} />
        ) : publications.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m71.publication.title")} className="space-y-2">
            {publications.data.items.map((item) => (
              <li key={item.id} className={card}>
                <h5 className="font-semibold">{item.title}</h5>
                <p>{t(`m71.publicationKind.${camel(item.kind)}`)}</p>
                <Badge>{t(`m71.publicationStatus.${camel(item.status)}`)}</Badge>
                {item.doi && <p>{t("m71.publication.doi", { doi: item.doi })}</p>}
              </li>
            ))}
          </ul>
        )}
        <ResearchPagination data={publications.data} onPageChange={publications.setPage} />
      </section>
    </div>
  );
}

function BudgetLines({ grant }: { readonly grant: ResearchGrant }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const budget = useList(
    (scope) => queryKeys.m71.researchBudgetLines(scope, grant.id),
    "/research-budget-lines",
    budgetPage,
    { grantId: grant.id },
  );
  return (
    <div className="space-y-1">
      <h6 className="font-semibold">{t("m71.budget.title")}</h6>
      {!budget.data ? (
        <TimeQueryState query={budget} />
      ) : budget.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m71.budget.title")} className="space-y-1">
          {budget.data.items.map((line) => (
            <li key={line.id}>
              <span>{line.label}</span>{" "}
              <Badge>{t(`m71.budgetCategory.${camel(line.category)}`)}</Badge>
              <p>
                {t("m71.budget.amounts", {
                  budget: formatMoney(line.budgetAmount, line.currency, safe),
                  spent: formatMoney(line.spentAmount, line.currency, safe),
                })}
              </p>
            </li>
          ))}
        </ul>
      )}
      <ResearchPagination data={budget.data} onPageChange={budget.setPage} />
    </div>
  );
}
