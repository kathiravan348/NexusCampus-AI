import type { PurchaseRequisition, Vendor } from "@nexus/contracts";
import { formatMoney, formatNumber, useText } from "@nexus/i18n";
import { usePurchaseRequisition, usePurchaseRequisitions } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useId, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { readFailed } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { RequisitionActions } from "./RequisitionActions";
import { RequisitionForm } from "./RequisitionForm";
import { RequisitionManagerPanels } from "./RequisitionManagerPanels";
import { accessDenied, useDateTime } from "./actionError";

type VendorMap = ReadonlyMap<string, Vendor>;

const REQUISITION_STATUS_TONE = {
  draft: "neutral",
  submitted: "info",
  approved: "success",
  rejected: "danger",
  cancelled: "neutral",
} as const;

function RequisitionDetailPanel(props: {
  readonly detailId: string;
  readonly requisitionId: string;
  readonly detail: ReturnType<typeof usePurchaseRequisition>;
  readonly savedDraft: PurchaseRequisition | null;
  readonly access: RequisitionsTabProps;
}) {
  const t = useText();
  const { safeLocale } = useDateTime();
  const { detail } = props;
  const { canManage, canRequest, staffProfileId, ownProfileIds, vendorsById } = props.access;
  const readable = readFailed(detail) ? undefined : detail.data;
  const req = readable ?? (accessDenied(detail.error) ? null : props.savedDraft);

  return (
    <div id={props.detailId} className="space-y-3 border-t border-border-default pt-3">
      <h4 className="text-body-sm font-semibold text-text-primary">
        {t("m58.requisitions.linesTitle")}
      </h4>
      {!req ? (
        <TimeQueryState query={detail} />
      ) : (
        <div className="space-y-2">
          {req.decisionNote && (
            <p className="break-words text-body-sm text-text-secondary">
              {t("m58.requisitions.decisionNote", { note: req.decisionNote })}
            </p>
          )}
          <ul aria-label={t("m58.requisitions.linesTitle")} className="space-y-2">
            {req.lines.map((line) => {
              const qty = formatNumber(line.quantity, safeLocale);
              const unit = formatMoney(line.estimatedUnitCost, req.currency, safeLocale);
              const total = formatMoney(
                line.quantity * line.estimatedUnitCost,
                req.currency,
                safeLocale,
              );
              return (
                <li
                  key={line.lineNo}
                  className="space-y-1 rounded-md border border-border-default p-3 text-body-sm"
                >
                  <p className="break-words font-semibold text-text-primary">{line.description}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-text-secondary">
                    <span>{t("m58.requisitions.quantity", { quantity: qty })}</span>
                    <span>{t("m58.requisitions.estimatedUnitCost", { amount: unit })}</span>
                    <span className="font-medium text-text-primary">
                      {t("m58.requisitions.estimatedTotal", { amount: total })}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          {readable && (
            <RequisitionActions
              requisition={readable}
              canSubmit={canRequest && readable.requestedByStaffProfileId === staffProfileId}
              canCancel={
                (canManage && staffProfileId !== null) ||
                (canRequest && readable.requestedByStaffProfileId === staffProfileId)
              }
              canDecide={
                canManage &&
                staffProfileId !== null &&
                !ownProfileIds.has(readable.requestedByStaffProfileId)
              }
            />
          )}
        </div>
      )}
      {canManage && !accessDenied(detail.error) && (
        <RequisitionManagerPanels
          requisitionId={props.requisitionId}
          canDecideComparison={staffProfileId !== null}
          writableRequisition={staffProfileId !== null ? readable : undefined}
          vendorsById={vendorsById}
          today={props.access.today}
          onOrderRaised={props.access.onOrderRaised}
        />
      )}
    </div>
  );
}

export interface RequisitionsTabProps {
  readonly canManage: boolean;
  readonly canRequest: boolean;
  readonly canReadStock: boolean;
  readonly staffProfileId: string | null;
  readonly ownProfileIds: ReadonlySet<string>;
  readonly vendorsById: VendorMap;
  readonly today: string;
  readonly onOrderRaised: (id: string) => void;
}

export function RequisitionsTab(props: RequisitionsTabProps) {
  const t = useText();
  const online = useOnline();
  const { dt } = useDateTime();
  const headingId = useId();
  const detailId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [created, setCreated] = useState<PurchaseRequisition | null>(null);
  const paging = usePageState();
  const requisitions = usePurchaseRequisitions(pageOf(paging));
  const detail = usePurchaseRequisition(selectedId);
  const listUnavailable = !requisitions.data || readFailed(requisitions);
  const listed = listUnavailable ? [] : requisitions.data.items;
  const canShowSavedDraft = props.canRequest && !accessDenied(requisitions.error);
  const fallback =
    canShowSavedDraft && created && !listed.some(({ id }) => id === created.id) ? created : null;
  const recentQuery = usePurchaseRequisition(fallback?.id ?? null);
  const recent =
    fallback && !accessDenied(recentQuery.error) ? (recentQuery.data ?? fallback) : null;
  const items = recent ? [recent, ...listed] : listed;

  return (
    <section aria-labelledby={headingId} className="space-y-3">
      <h2 id={headingId} className="text-section-title font-semibold text-text-primary">
        {t("m58.requisitions.title")}
      </h2>
      {props.canRequest && (
        <RequisitionForm
          canReadStock={props.canReadStock}
          onCreated={(requisition) => {
            setCreated(requisition);
            setSelectedId(requisition.id);
          }}
        />
      )}
      {!online && (props.canRequest || (props.canManage && props.staffProfileId !== null)) && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t("m58.action.offline")}
        </p>
      )}
      {listUnavailable && <TimeQueryState query={requisitions} />}
      {!listUnavailable && items.length === 0 && <EmptyState title={t("m58.requisitions.empty")} />}
      {items.length > 0 && (
        <ul aria-label={t("m58.requisitions.title")} className="space-y-3">
          {items.map((req) => {
            const expanded = selectedId === req.id;
            return (
              <li
                key={req.id}
                className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 tabIndex={-1} className="break-words font-semibold text-text-primary">
                    {req.number}
                  </h3>
                  <Badge tone={REQUISITION_STATUS_TONE[req.status]}>
                    {t(`m58.requisitionStatus.${camel(req.status)}`)}
                  </Badge>
                </div>
                <p className="break-words text-body-sm text-text-secondary">{req.purpose}</p>
                <p className="text-body-sm text-text-secondary">
                  {req.submittedAt
                    ? t("m58.requisitions.submittedAt", { date: dt(req.submittedAt) })
                    : t("m58.requisitions.notSubmitted")}
                </p>
                <Button
                  variant="secondary"
                  className="min-h-14"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  onClick={() => setSelectedId(expanded ? null : req.id)}
                >
                  {t(expanded ? "m58.details.hide" : "m58.details.view")}
                </Button>
                {expanded && (
                  <RequisitionDetailPanel
                    detailId={detailId}
                    requisitionId={req.id}
                    detail={detail}
                    savedDraft={recent?.id === req.id ? recent : null}
                    access={props}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={requisitions.data} loading={requisitions.isFetching} />
    </section>
  );
}
