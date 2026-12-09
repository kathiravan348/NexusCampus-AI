import {
  AccreditationCriterionSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationFrameworkSchema,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  pageSchema,
  type AccreditationCriterion,
  type AccreditationFramework,
  type Page,
} from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { NO_PERSIST, queryKeys, useScopedQuery, type KeyScope, type Parser } from "@nexus/services";
import {
  Badge,
  Button,
  DataTablePagination,
  EmptyState,
  type DataTablePaginationProps,
} from "@nexus/ui-core";
import { useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState, useM49StaffName } from "../m49/StaffPicker";
import { accessDenied } from "./actionError";
import { EvidenceActions } from "./EvidenceActions";
import { evidenceLabel } from "./EvidenceSourcePicker";
const frameworksPage = pageSchema(AccreditationFrameworkSchema);
const criteriaPage = pageSchema(AccreditationCriterionSchema);
const evidencePage = pageSchema(AccreditationEvidenceLinkSchema);
type Access = { readonly canManage: boolean; readonly online: boolean };
function useCatalog<T>(
  key: (scope: KeyScope) => readonly unknown[],
  path: string,
  schema: Parser<Page<T>>,
  canManage: boolean,
  filters: Readonly<Record<string, string>> = {},
) {
  const query = useScopedQuery(
    (scope) => [...key(scope), "catalog", canManage],
    async (client, signal) => {
      const fetchPage = (page: number) =>
        client.get(path, schema, { ...filters, page, pageSize: PAGE_SIZE_MAX }, { signal });
      const first = await fetchPage(1);
      const items = [...first.items];
      for (let page = 2; (page - 1) * first.pageSize < first.total; page++) {
        const next = await fetchPage(page);
        items.push(...next.items);
      }
      return items;
    },
  );
  return { ...query, data: accessDenied(query.error) ? undefined : query.data };
}
export function useFrameworkCatalog(canManage: boolean) {
  return useCatalog(
    queryKeys.m72.accreditationFrameworks,
    "/accreditation-frameworks",
    frameworksPage,
    canManage,
  );
}

export function useCriterionCatalog(frameworkId: string, canManage: boolean) {
  return useCatalog(
    (scope) => queryKeys.m72.accreditationCriteria(scope, frameworkId),
    "/accreditation-criteria",
    criteriaPage,
    canManage,
    { frameworkId },
  );
}

export function useAccreditationPage<T>(
  key: (scope: KeyScope) => readonly unknown[],
  path: string,
  schema: Parser<Page<T>>,
  canManage: boolean,
  filters: Readonly<Record<string, string>> = {},
) {
  const [{ page, total: previousTotal }, setPaging] = useState({ page: 1, total: 0 });
  const query = useScopedQuery(
    (scope) => [...key(scope), "page", page, canManage],
    (client, signal) =>
      client.get(path, schema, { ...filters, page, pageSize: PAGE_SIZE_DEFAULT }, { signal }),
    true,
    NO_PERSIST,
  );
  const denied = accessDenied(query.error);
  const data = denied ? undefined : query.data;
  const total = denied ? 0 : (data?.total ?? previousTotal);
  const result = { ...query, data, page, total };
  return { ...result, setPage: (next: number) => setPaging({ page: next, total }) };
}

export function AccreditationPagination(
  props: Pick<DataTablePaginationProps, "page" | "total" | "onPageChange">,
) {
  if (props.total <= PAGE_SIZE_DEFAULT) return null;
  return (
    <div className="[&_button]:min-h-11 [&_button]:min-w-11">
      <DataTablePagination {...props} pageSize={PAGE_SIZE_DEFAULT} />
    </div>
  );
}

export function FrameworksTab({ canManage, online }: Access) {
  const t = useText();
  const frameworks = useFrameworkCatalog(canManage);
  const [selected, setSelected] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const detailId = useId();
  if (!frameworks.data) return <TimeQueryState query={frameworks} />;
  const visible = frameworks.data.filter((item) => canManage || item.status === "active");
  const current = Math.min(page, Math.max(1, Math.ceil(visible.length / PAGE_SIZE_DEFAULT)));
  const start = (current - 1) * PAGE_SIZE_DEFAULT;

  return (
    <section className="space-y-3">
      <h2 className="text-section-title font-semibold">{t("m72.tab.frameworks")}</h2>
      {visible.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul className="space-y-2">
          {visible.slice(start, start + PAGE_SIZE_DEFAULT).map((framework) => {
            const expanded = selected === framework.id;
            return (
              <li
                key={framework.id}
                className="min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3"
              >
                <h3 className="font-semibold">{framework.name}</h3>
                <p>{framework.code}</p>
                <p>{t("m72.framework.authority", { name: framework.authority })}</p>
                <p>{t("m72.framework.version", { version: framework.version })}</p>
                <div className="flex flex-wrap gap-2">
                  <Badge>{t(`m72.frameworkStatus.${camel(framework.status)}`)}</Badge>
                  {framework.demo && <Badge>{t("m72.framework.demo")}</Badge>}
                </div>
                <Button
                  className="min-h-11"
                  variant="secondary"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelected(expanded ? null : framework.id)}
                >
                  {t(expanded ? "m72.framework.hideCriteria" : "m72.framework.viewCriteria")}
                </Button>
                {expanded && (
                  <div id={detailId}>
                    <CriteriaList framework={framework} canManage={canManage} online={online} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AccreditationPagination
        page={current}
        total={visible.length}
        onPageChange={(next) => {
          setSelected(null);
          setPage(next);
        }}
      />
    </section>
  );
}

type CriterionTree = ReadonlyMap<string | null, readonly AccreditationCriterion[]>;
type CriteriaAccess = Access & { readonly framework: AccreditationFramework };
function CriteriaList(access: CriteriaAccess) {
  const criteria = useCriterionCatalog(access.framework.id, access.canManage);
  if (!criteria.data) return <TimeQueryState query={criteria} />;
  const children = new Map<string | null, AccreditationCriterion[]>();
  for (const criterion of [...criteria.data].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const siblings = children.get(criterion.parentId) ?? [];
    siblings.push(criterion);
    children.set(criterion.parentId, siblings);
  }
  return <CriterionBranches parentId={null} childrenByParent={children} {...access} />;
}

function CriterionBranches({
  parentId,
  childrenByParent,
  ...access
}: CriteriaAccess & {
  readonly parentId: string | null;
  readonly childrenByParent: CriterionTree;
}) {
  const t = useText();
  const [page, setPage] = useState(1);
  const siblings = childrenByParent.get(parentId) ?? [];
  const current = Math.min(page, Math.max(1, Math.ceil(siblings.length / PAGE_SIZE_DEFAULT)));
  const start = (current - 1) * PAGE_SIZE_DEFAULT;
  if (siblings.length === 0) return <EmptyState title={t("common.empty")} />;
  return (
    <div className="space-y-2">
      <ul
        className="space-y-2"
        aria-label={parentId === null ? t("m72.framework.criteria") : undefined}
      >
        {siblings.slice(start, start + PAGE_SIZE_DEFAULT).map((criterion) => (
          <CriterionItem
            key={criterion.id}
            criterion={criterion}
            childrenByParent={childrenByParent}
            {...access}
          />
        ))}
      </ul>
      <AccreditationPagination page={current} total={siblings.length} onPageChange={setPage} />
    </div>
  );
}

function CriterionItem({
  criterion,
  childrenByParent,
  ...access
}: CriteriaAccess & {
  readonly criterion: AccreditationCriterion;
  readonly childrenByParent: CriterionTree;
}) {
  const { framework, canManage, online } = access;
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const staffName = useM49StaffName();
  const heading = useRef<HTMLHeadingElement>(null);
  const actions = { online, focusTarget: heading };
  const evidence = useAccreditationPage(
    (scope) => queryKeys.m72.accreditationEvidenceLinks(scope, criterion.id),
    "/accreditation-evidence-links",
    evidencePage,
    canManage,
    { criterionId: criterion.id },
  );
  const rows = evidence.data?.items.filter((item) => canManage || item.status === "accepted");

  return (
    <li className="space-y-2 border-s border-border-default ps-2">
      <h4 ref={heading} tabIndex={-1} className="font-semibold">
        {t("m72.framework.criterionLabel", { code: criterion.code, title: criterion.title })}
      </h4>
      {canManage && evidence.data && framework.status === "active" && (
        <EvidenceActions
          kind="link"
          criterionId={criterion.id}
          institutionTypes={framework.institutionTypes}
          {...actions}
        />
      )}
      {!rows ? (
        <TimeQueryState query={evidence} />
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m72.evidence.empty")}</p>
      ) : (
        <ul className="space-y-2" aria-label={t("m72.evidence.title")}>
          {rows.map((item) => (
            <li
              key={item.id}
              className="min-w-0 space-y-1 break-words rounded-lg border border-border-default p-2"
            >
              <p>{t(evidenceLabel(item))}</p>
              <p>{item.summary}</p>
              <div className="flex flex-wrap gap-2">
                <Badge>{t(`m72.evidenceStatus.${camel(item.status)}`)}</Badge>
                {item.aiSuggested && <Badge>{t("m72.evidence.ai")}</Badge>}
              </div>
              {item.reviewedByStaffProfileId && item.reviewedAt && (
                <p>
                  {t("m72.review.by", {
                    name: staffName(item.reviewedByStaffProfileId),
                    date: formatDateTime(item.reviewedAt, { locale: safeLocale, timeZone }),
                  })}
                </p>
              )}
              {canManage && <EvidenceActions kind="review" item={item} {...actions} />}
            </li>
          ))}
        </ul>
      )}
      <AccreditationPagination
        page={evidence.page}
        total={evidence.total}
        onPageChange={evidence.setPage}
      />
      {childrenByParent.has(criterion.id) && (
        <CriterionBranches
          parentId={criterion.id}
          childrenByParent={childrenByParent}
          {...access}
        />
      )}
    </li>
  );
}
