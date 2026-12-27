import {
  InternshipKindSchema,
  InternshipStatusSchema,
  type Internship,
  type InternshipKind,
  type InternshipStatus,
} from "@nexus/contracts";
import {
  formatDate,
  formatMoney,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useInternships } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM68Permission } from "./actionError";
import { InternshipDialog } from "./InternshipDialogs";
import { InternshipHours } from "./InternshipHours";
import { InternshipStatusActions } from "./InternshipStatusActions";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function internshipLabel(internship: Internship): string {
  return `${internship.hostName} — ${internship.role}`;
}

const KIND_TONE: Readonly<Record<InternshipKind, "brand" | "info" | "neutral">> = {
  internship: "info",
  apprenticeship: "brand",
  industrial_training: "neutral",
};

const STATUS_TONE: Readonly<Record<InternshipStatus, "neutral" | "info" | "success" | "danger">> = {
  planned: "neutral",
  active: "info",
  completed: "success",
  terminated: "danger",
};

/**
 * Internships list (M68, `m68.internship.read`).
 * Renders rows strictly as the server orders and scopes them; workplace supervisor name and
 * email appear only inside an opened internship (V-7).
 */
export function InternshipsTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM68Permission("m68.internship.manage");
  const [status, setStatus] = useState<InternshipStatus | "">("");
  const [kind, setKind] = useState<InternshipKind | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const internshipsFilter = {
    ...(status === "" ? {} : { status }),
    ...(kind === "" ? {} : { kind }),
  };
  const paging = usePageState(JSON.stringify(internshipsFilter));
  const internships = useInternships({ ...internshipsFilter, ...pageOf(paging) });
  const staffName = useStaffName();

  const statusOptions = [
    { value: "", label: t("m68.filter.allStatuses") },
    ...InternshipStatusSchema.options.map((value) => ({
      value,
      label: t(`m68.internship.status.${camel(value)}`),
    })),
  ];

  const kindOptions = [
    { value: "", label: t("m68.filter.allKinds") },
    ...InternshipKindSchema.options.map((value) => ({
      value,
      label: t(`m68.internship.kind.${camel(value)}`),
    })),
  ];

  const rows = internships.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m68.tab.internships")}</h2>
        {canManage && (
          <div className="flex flex-wrap items-center gap-3">
            <InternshipDialog internships={rows ?? []} onNotice={setNotice} />
            {!online && (
              <p className="text-body-sm text-text-secondary">{t("m68.action.offline")}</p>
            )}
          </div>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m68.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as InternshipStatus | "");
              setOpenId(null);
            }}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m68.filter.kind")}
            options={kindOptions}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as InternshipKind | "");
              setOpenId(null);
            }}
          />
        </div>
      </div>
      {!rows ? (
        <TimeQueryState query={internships} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m68.internship.empty")} />
      ) : (
        <ul aria-label={t("m68.tab.internships")} className="space-y-3">
          {rows.map((internship) => {
            const open = openId === internship.id;
            return (
              <InternshipCard
                key={internship.id}
                internship={internship}
                internships={rows}
                mentorName={staffName(internship.mentorStaffProfileId)}
                open={open}
                onToggle={() => setOpenId(open ? null : internship.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={internships.data} loading={internships.isPlaceholderData} />
    </section>
  );
}

function InternshipCard({
  internship,
  internships,
  mentorName,
  open,
  onToggle,
  onNotice,
}: {
  readonly internship: Internship;
  readonly internships: readonly Internship[];
  readonly mentorName: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", internship.learnerId);

  const stipendText =
    internship.stipendMonthly !== null && internship.currency !== null
      ? t("m68.internship.stipendPerMonth", {
          amount: formatMoney(internship.stipendMonthly, internship.currency, safeLocale),
        })
      : t("m68.internship.unpaid");

  const creditsText =
    internship.credits !== null
      ? formatNumber(internship.credits, safeLocale)
      : t("m68.common.none");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{internship.hostName}</h3>
            <span className="text-body-sm font-medium text-text-secondary">{internship.role}</span>
            <Badge tone={KIND_TONE[internship.kind]}>
              {t(`m68.internship.kind.${camel(internship.kind)}`)}
            </Badge>
            <Badge tone={STATUS_TONE[internship.status]}>
              {t(`m68.internship.status.${camel(internship.status)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{learnerName}</span>
            <span>{t("m68.internship.mentor", { name: mentorName })}</span>
            <span>
              {t("m68.internship.dates", {
                starts: formatDate(internship.startsOn, { locale: safeLocale, timeZone }),
                ends: formatDate(internship.endsOn, { locale: safeLocale, timeZone }),
              })}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InternshipDialog internship={internship} internships={internships} onNotice={onNotice} />
          <InternshipStatusActions internship={internship} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m68.internship.hideDetails" : "m68.internship.showDetails")}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
        <span>
          {t("m68.internship.requiredHours", {
            hours: formatNumber(internship.requiredHours, safeLocale),
          })}
        </span>
        <span>{t("m68.internship.credits", { credits: creditsText })}</span>
        <span className="font-medium text-text-primary">{stipendText}</span>
      </div>
      {internship.status === "terminated" && internship.terminatedReason !== null && (
        <p className="text-body-sm text-text-secondary">
          {t("m68.internship.terminatedReason", { reason: internship.terminatedReason })}
        </p>
      )}
      {open && (
        <div className="space-y-1 border-t border-border-default pt-2 text-body-sm text-text-primary">
          <p>
            {t("m68.internship.supervisor", {
              name: internship.supervisorName,
              email: internship.supervisorEmail,
            })}
          </p>
          <InternshipHours internshipId={internship.id} />
        </div>
      )}
    </li>
  );
}
