import {
  LogbookEntryStatusSchema,
  type Internship,
  type LogbookEntry,
  type LogbookEntryStatus,
} from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useInternships, useLogbookEntries, useInternshipsByIds } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM68Permission } from "./actionError";
import { card, internshipLabel } from "./InternshipsTab";
import { LogbookReviewActions } from "./LogbookReviewActions";
import { LogbookWeekForm } from "./LogbookWeekForm";

const STATUS_TONE: Readonly<
  Record<LogbookEntryStatus, "neutral" | "info" | "success" | "warning">
> = {
  draft: "neutral",
  submitted: "info",
  approved: "success",
  returned: "warning",
};

/**
 * Weekly logbook entries (M68, `m68.internship.read`).
 * Renders weeks strictly as the server scopes and orders them (drafts appear only to the learner);
 * tasks, learning and returned supervisor comments mount only when "Show entry" is opened (V-7).
 */
export function LogbookTab() {
  const t = useText();
  const online = useOnline();
  const canApprove = useM68Permission("m68.logbook.approve");
  const [internshipId, setInternshipId] = useState("");
  const [status, setStatus] = useState<LogbookEntryStatus | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const internships = useInternships();
  const entriesFilter = {
    ...(internshipId === "" ? {} : { internshipId }),
    ...(status === "" ? {} : { status }),
  };
  const paging = usePageState(JSON.stringify(entriesFilter));
  const entries = useLogbookEntries({ ...entriesFilter, ...pageOf(paging) });

  const shownInternships = useInternshipsByIds(
    (entries.data?.items ?? []).map((row) => row.internshipId),
  );
  const labelOf = (id: string) => {
    const row = shownInternships.get(id);
    return row ? internshipLabel(row) : t("m68.common.unknownInternship");
  };
  const internshipOptions = [
    { value: "", label: t("m68.filter.allInternships") },
    ...(internships.data?.items ?? []).map((row) => ({
      value: row.id,
      label: internshipLabel(row),
    })),
  ];

  const statusOptions = [
    { value: "", label: t("m68.filter.allStatuses") },
    ...LogbookEntryStatusSchema.options.map((value) => ({
      value,
      label: t(`m68.logbook.status.${camel(value)}`),
    })),
  ];

  const rows = entries.data?.items ?? null;

  const internshipList = internships.data?.items ?? [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-section-title font-semibold">{t("m68.tab.logbook")}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <LogbookWeekForm internships={internshipList} onNotice={setNotice} />
          {canApprove && !online && (
            <p className="text-body-sm text-text-secondary">{t("m68.action.offline")}</p>
          )}
        </div>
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
            label={t("m68.filter.internship")}
            options={internshipOptions}
            value={internshipId}
            onChange={(event) => {
              setInternshipId(event.target.value);
              setOpenId(null);
            }}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m68.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as LogbookEntryStatus | "");
              setOpenId(null);
            }}
          />
        </div>
      </div>
      {!rows ? (
        <TimeQueryState query={entries} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m68.logbook.empty")} />
      ) : (
        <ul aria-label={t("m68.tab.logbook")} className="space-y-3">
          {rows.map((entry) => {
            const open = openId === entry.id;
            return (
              <LogbookEntryCard
                key={entry.id}
                entry={entry}
                internships={internshipList}
                internshipText={labelOf(entry.internshipId)}
                open={open}
                onToggle={() => setOpenId(open ? null : entry.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={entries.data} loading={entries.isPlaceholderData} />
    </section>
  );
}

function LogbookEntryCard({
  entry,
  internships,
  internshipText,
  open,
  onToggle,
  onNotice,
}: {
  readonly entry: LogbookEntry;
  readonly internships: readonly Internship[];
  readonly internshipText: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  const approvedText =
    entry.approvedAt !== null
      ? formatDateTime(entry.approvedAt, { locale: safeLocale, timeZone })
      : t("m68.common.none");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">
              {t("m68.logbook.weekStarting", {
                date: formatDate(entry.weekStarting, { locale: safeLocale, timeZone }),
              })}
            </h3>
            <Badge tone={STATUS_TONE[entry.status]}>
              {t(`m68.logbook.status.${camel(entry.status)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{internshipText}</span>
            <span>{t("m68.logbook.hours", { hours: formatNumber(entry.hours, safeLocale) })}</span>
            <span>{t("m68.logbook.approvedAt", { time: approvedText })}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <LogbookWeekForm entry={entry} internships={internships} onNotice={onNotice} />
          <LogbookReviewActions entry={entry} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m68.logbook.hideEntry" : "m68.logbook.showEntry")}
          </Button>
        </div>
      </div>
      {open && (
        <div className="space-y-2 border-t border-border-default pt-2 text-body-sm">
          <div className="space-y-0.5">
            <p className="font-medium text-text-secondary">{t("m68.logbook.tasksLabel")}</p>
            <p className="text-text-primary">{entry.tasks}</p>
          </div>
          <div className="space-y-0.5">
            <p className="font-medium text-text-secondary">{t("m68.logbook.learningLabel")}</p>
            <p className="text-text-primary">{entry.learning}</p>
          </div>
          {entry.status === "returned" && entry.supervisorComment !== null && (
            <div className="space-y-0.5">
              <p className="font-medium text-text-secondary">
                {t("m68.logbook.supervisorCommentLabel")}
              </p>
              <p className="text-text-primary">{entry.supervisorComment}</p>
            </div>
          )}
        </div>
      )}
    </li>
  );
}
