import { OutPassStatusSchema, type OutPass, type OutPassStatus } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useOutPasses } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM53Permission } from "./actionError";
import { card } from "./BlocksTab";
import { OutPassActions, RequestOutPassDialog } from "./OutPassDialogs";

const PASS_TONE: Readonly<
  Record<OutPassStatus, "neutral" | "info" | "danger" | "brand" | "success">
> = {
  requested: "neutral",
  approved: "info",
  rejected: "danger",
  out: "brand",
  returned: "success",
  overdue: "danger",
};

/**
 * Hostel out-passes (M53). Server scopes rows per role.
 * `reason` is sealed personal data (V-7): rendered only inside an opened row, never in titles, URLs, toasts or logs.
 */
export function OutPassesTab() {
  const t = useText();
  const online = useOnline();
  const canRequest = useM53Permission("m53.outpass.request");
  const canApprove = useM53Permission("m53.outpass.approve");
  const [status, setStatus] = useState<OutPassStatus | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const passesFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(passesFilter));
  const passes = useOutPasses({ ...passesFilter, ...pageOf(paging) });
  const staffName = useStaffName();

  const statusOptions = [
    { value: "", label: t("m53.filter.allStatuses") },
    ...OutPassStatusSchema.options.map((value) => ({
      value,
      label: t(`m53.outPass.status.${camel(value)}`),
    })),
  ];

  const sorted = passes.data
    ? [...passes.data.items].sort((a, b) => Date.parse(b.leaveAt) - Date.parse(a.leaveAt))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m53.tab.outPasses")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <RequestOutPassDialog onNotice={setNotice} />
          {(canRequest || canApprove) && !online && (
            <p className="text-body-sm text-text-secondary">{t("m53.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m53.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as OutPassStatus | "");
              setOpenId(null);
            }}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          aria-pressed={status === "overdue"}
          onClick={() => {
            setStatus(status === "overdue" ? "" : "overdue");
            setOpenId(null);
          }}
        >
          {t("m53.filter.showOverdue")}
        </Button>
      </div>
      {!sorted ? (
        <TimeQueryState query={passes} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m53.tab.outPasses")} className="space-y-3">
          {sorted.map((pass) => {
            const open = openId === pass.id;
            return (
              <OutPassCard
                key={pass.id}
                pass={pass}
                deciderName={
                  pass.decidedByStaffProfileId === null
                    ? null
                    : staffName(pass.decidedByStaffProfileId)
                }
                open={open}
                onToggle={() => setOpenId(open ? null : pass.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={passes.data} loading={passes.isPlaceholderData} />
    </section>
  );
}

function OutPassCard({
  pass,
  deciderName,
  open,
  onToggle,
  onNotice,
}: {
  readonly pass: OutPass;
  readonly deciderName: string | null;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", pass.learnerId);
  const time = (instant: string) => formatDateTime(instant, { locale: safeLocale, timeZone });

  return (
    <li
      className={card}
      aria-label={pass.status === "overdue" ? t("m53.outPass.status.overdue") : undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{learnerName}</h3>
            <Badge tone="neutral">{t(`m53.outPass.collector.${camel(pass.collectorKind)}`)}</Badge>
            <Badge tone={PASS_TONE[pass.status]}>
              {t(`m53.outPass.status.${camel(pass.status)}`)}
            </Badge>
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m53.outPass.window", {
              leave: time(pass.leaveAt),
              returnBy: time(pass.returnBy),
            })}
          </p>
          {pass.leftAt !== null && (
            <p className="text-body-sm text-text-secondary">
              {t("m53.outPass.leftAt", { time: time(pass.leftAt) })}
            </p>
          )}
          {pass.returnedAt !== null && (
            <p className="text-body-sm text-text-secondary">
              {t("m53.outPass.returnedAt", { time: time(pass.returnedAt) })}
            </p>
          )}
          {pass.status === "overdue" && (
            <p className="text-body-sm text-danger-text">
              {t("m53.outPass.overdueSince", { time: time(pass.returnBy) })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OutPassActions pass={pass} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m53.outPass.hideDetails" : "m53.outPass.showDetails")}
          </Button>
        </div>
      </div>
      {open && (
        <div className="space-y-1 border-t border-border-default pt-2 text-body-sm text-text-secondary">
          <p className="text-text-primary">{t("m53.outPass.reason", { reason: pass.reason })}</p>
          {pass.guardianApprovedAt !== null && (
            <p>{t("m53.outPass.guardianApproved", { time: time(pass.guardianApprovedAt) })}</p>
          )}
          {deciderName !== null && pass.decidedAt !== null && (
            <p>{t("m53.outPass.decidedBy", { name: deciderName, time: time(pass.decidedAt) })}</p>
          )}
        </div>
      )}
    </li>
  );
}
