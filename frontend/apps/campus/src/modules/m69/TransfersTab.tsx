import {
  CreditTransferStatusSchema,
  type CreditTransfer,
  type CreditTransferStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useCreditTransfers } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM69Permission } from "./actionError";
import { TransferDecisionActions } from "./DecisionActions";
import { card } from "./LearnersTab";
import { TransferRequestDialog } from "./TransferRequestDialog";

const STATUS_TONE: Readonly<Record<CreditTransferStatus, "neutral" | "success" | "danger">> = {
  requested: "neutral",
  approved: "success",
  rejected: "danger",
};

/**
 * Credit transfers (M69, `m69.international.read`; decisions require `m69.transfer.decide`).
 * Evidence files show count only (never file ids).
 */
export function TransfersTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [status, setStatus] = useState<CreditTransferStatus | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const transfers = useCreditTransfers(status === "" ? {} : { status });
  const staffName = useStaffName();

  const statusOptions = [
    { value: "", label: t("m69.filter.allStatuses") },
    ...CreditTransferStatusSchema.options.map((value) => ({
      value,
      label: t(`m69.transfer.status.${camel(value)}`),
    })),
  ];

  const rows = transfers.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m69.tab.transfers")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <TransferRequestDialog onNotice={setNotice} />
          {canManage && !online && (
            <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m69.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => setStatus(event.target.value as CreditTransferStatus | "")}
          />
        </div>
      </div>
      {!rows ? (
        <TimeQueryState query={transfers} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m69.transfer.empty")} />
      ) : (
        <ul aria-label={t("m69.tab.transfers")} className="space-y-3">
          {rows.map((transfer) => (
            <TransferCard
              key={transfer.id}
              transfer={transfer}
              deciderName={
                transfer.decidedByStaffProfileId !== null
                  ? staffName(transfer.decidedByStaffProfileId)
                  : null
              }
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function TransferCard({
  transfer,
  deciderName,
  onNotice,
}: {
  readonly transfer: CreditTransfer;
  readonly deciderName: string | null;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", transfer.learnerId);

  const grantedText =
    transfer.grantedCredits !== null
      ? formatNumber(transfer.grantedCredits, safeLocale)
      : t("m69.common.none");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-text-primary">{learnerName}</h3>
          <Badge tone={STATUS_TONE[transfer.status]}>
            {t(`m69.transfer.status.${camel(transfer.status)}`)}
          </Badge>
        </div>
        <span className="text-body-sm text-text-secondary">
          {t("m69.transfer.evidenceCount", { count: transfer.evidenceFileIds.length })}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-primary">
        <span className="font-medium">{transfer.externalInstitution}</span>
        <span className="text-text-secondary">{transfer.externalCourse}</span>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m69.transfer.credits", {
          external: formatNumber(transfer.externalCredits, safeLocale),
          granted: grantedText,
        })}
      </p>
      {transfer.status === "rejected" && transfer.reason !== null && (
        <p className="text-body-sm text-text-primary">
          {t("m69.transfer.reason", { reason: transfer.reason })}
        </p>
      )}
      <p className="text-body-sm text-text-secondary">
        {deciderName !== null && transfer.decidedAt !== null
          ? t("m69.common.decidedBy", {
              name: deciderName,
              time: formatDateTime(transfer.decidedAt, { locale: safeLocale, timeZone }),
            })
          : t("m69.common.notDecided")}
      </p>
      <TransferDecisionActions transfer={transfer} onNotice={onNotice} />
    </li>
  );
}
