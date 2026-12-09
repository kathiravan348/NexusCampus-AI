import {
  PAGE_SIZE_DEFAULT,
  ResearchEthicsApprovalSchema,
  pageSchema,
  type ResearchEthicsApproval,
} from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { queryKeys, useResearchProject, useScopedQuery } from "@nexus/services";
import { Badge, DataTablePagination, EmptyState } from "@nexus/ui-core";
import { useRef, useState, type RefObject } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { EthicsActions } from "./EthicsActions";

const ethicsPage = pageSchema(ResearchEthicsApprovalSchema);
type Access = {
  readonly online: boolean;
  readonly canManage: boolean;
  readonly canDecide: boolean;
  readonly ownStaffIds: ReadonlySet<string>;
};

export function EthicsTab(access: Access) {
  const t = useText();
  const [page, setPage] = useState(1);
  const approvals = useScopedQuery(
    (scope) => [...queryKeys.m71.researchEthicsApprovals(scope, null), page],
    (client, signal) =>
      client.get(
        "/research-ethics-approvals",
        ethicsPage,
        { page, pageSize: PAGE_SIZE_DEFAULT },
        { signal },
      ),
  );
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <section className="space-y-3">
      <h2 ref={heading} tabIndex={-1} className="text-section-title font-semibold">
        {t("m71.tab.ethics")}
      </h2>
      {!approvals.data ? (
        <TimeQueryState query={approvals} />
      ) : approvals.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m71.tab.ethics")} className="space-y-2">
          {approvals.data.items.map((row) => (
            <EthicsRow key={row.id} row={row} heading={heading} {...access} />
          ))}
        </ul>
      )}
      {approvals.data && approvals.data.total > approvals.data.pageSize && (
        <div className="[&_button]:min-h-11 [&_button]:min-w-11">
          <DataTablePagination
            page={page}
            pageSize={approvals.data.pageSize}
            total={approvals.data.total}
            onPageChange={setPage}
          />
        </div>
      )}
    </section>
  );
}

function EthicsRow({
  row,
  heading,
  online,
  canManage,
  canDecide,
  ownStaffIds,
}: Access & {
  readonly row: ResearchEthicsApproval;
  readonly heading: RefObject<HTMLElement>;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const date = useCalendarDate();
  const project = useResearchProject(row.projectId);
  const visible = project.isError ? undefined : project.data;
  const eligible =
    canDecide &&
    !!visible &&
    visible.team.every(({ staffProfileId }) => !ownStaffIds.has(staffProfileId));
  const formatTime = (value: string) =>
    formatDateTime(value, {
      locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
      timeZone,
    });
  return (
    <li className="min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3">
      <h3 className="font-semibold">{visible?.title ?? t("m71.ethics.projectUnavailable")}</h3>
      <p>{row.committeeName}</p>
      <Badge>{t(`m71.ethicsStatus.${camel(row.status)}`)}</Badge>
      {row.submittedAt && (
        <p>{t("m71.common.submittedAt", { date: formatTime(row.submittedAt) })}</p>
      )}
      {row.decidedAt && <p>{t("m71.ethics.decidedAt", { date: formatTime(row.decidedAt) })}</p>}
      {row.validFrom && row.validUntil && (
        <p>
          {t("m71.ethics.validity", { from: date(row.validFrom), until: date(row.validUntil) })}
        </p>
      )}
      {row.conditions && <p className="whitespace-pre-wrap">{row.conditions}</p>}
      {(canManage || eligible) && (
        <EthicsActions
          approval={row}
          online={online}
          focusTarget={heading}
          canSubmit={canManage}
          canDecide={eligible}
        />
      )}
    </li>
  );
}
