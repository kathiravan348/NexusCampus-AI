import {
  SafeguardingStatusSchema,
  type SafeguardingCase,
  type SafeguardingChronologyEntry,
  type SafeguardingEntryKind,
  type SafeguardingLevel,
  type SafeguardingStatus,
} from "@nexus/contracts";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useSafeguardingCases, useSafeguardingChronology } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM62StaffName, useOwnStaffProfileId } from "./actionError";
import { card } from "./PointsTab";
import { AddChronologyModal } from "./ChronologyForm";
import { OpenCaseModal, UpdateCaseModal } from "./SafeguardingForms";

const LEVEL_TONE: Readonly<Record<SafeguardingLevel, "neutral" | "info" | "warning" | "danger">> = {
  concern: "neutral",
  early_help: "info",
  referral: "warning",
  statutory: "danger",
};

const STATUS_TONE: Readonly<Record<SafeguardingStatus, "danger" | "warning" | "success">> = {
  open: "danger",
  monitoring: "warning",
  closed: "success",
};

const ENTRY_TONE: Readonly<
  Record<SafeguardingEntryKind, "neutral" | "info" | "warning" | "danger" | "success">
> = {
  concern: "warning",
  action: "info",
  meeting: "neutral",
  referral: "danger",
  outcome: "success",
};

/** Safeguarding cases and append-only chronology (M62, `m62.safeguarding.manage`). */
export function SafeguardingTab() {
  const t = useText();
  const [status, setStatus] = useState<SafeguardingStatus | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const casesFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(casesFilter));
  const cases = useSafeguardingCases({ ...casesFilter, ...pageOf(paging) });
  const items = useMemo(() => cases.data?.items ?? [], [cases.data?.items]);
  const ownStaffId = useOwnStaffProfileId();
  const staffName = useM62StaffName();

  const leadOptions = useMemo(() => {
    const ids = new Set<string>();
    if (ownStaffId) ids.add(ownStaffId);
    for (const item of items) ids.add(item.leadStaffProfileId);
    return [...ids].map((id) => ({ value: id, label: staffName(id) }));
  }, [items, ownStaffId, staffName]);

  // No default selection: the chronology is a second audited read, so it loads only on a choice.
  const selectedCase =
    selectedId !== null ? (items.find((item) => item.id === selectedId) ?? null) : null;

  const options = [
    { value: "", label: t("m62.filter.allStatuses") },
    ...SafeguardingStatusSchema.options.map((value) => ({
      value,
      label: t(`m62.case.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m62.tab.safeguarding")}</h2>
        <OpenCaseModal onNotice={setNotice} />
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      <div className="max-w-xs">
        <Select
          label={t("m62.filter.status")}
          options={options}
          value={status}
          onChange={(event) => setStatus(event.target.value as SafeguardingStatus | "")}
        />
      </div>
      {!cases.data ? (
        <TimeQueryState query={cases} />
      ) : items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <div className="space-y-4">
          <ul aria-label={t("m62.tab.safeguarding")} className="grid gap-2 sm:grid-cols-2">
            {items.map((item) => (
              <CaseCard
                key={item.id}
                item={item}
                selected={item.id === selectedCase?.id}
                leadOptions={leadOptions}
                onSelect={() => setSelectedId(item.id)}
                onNotice={setNotice}
              />
            ))}
          </ul>
          <Pager state={paging} data={cases.data} loading={cases.isPlaceholderData} />
          {selectedCase !== null && <ChronologyList item={selectedCase} onNotice={setNotice} />}
        </div>
      )}
    </section>
  );
}

function CaseCard({
  item,
  selected,
  leadOptions,
  onSelect,
  onNotice,
}: {
  readonly item: SafeguardingCase;
  readonly selected: boolean;
  readonly leadOptions: readonly { readonly value: string; readonly label: string }[];
  readonly onSelect: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (value: string) => formatDateTime(value, { locale: safeLocale, timeZone });
  const learner = usePatientName("learner", item.learnerId);

  return (
    <li className={card}>
      <h3>
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="min-h-11 w-full rounded-md text-start font-semibold text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          {learner}
        </button>
      </h3>
      <p className="text-body-sm font-medium text-text-primary">
        {t(`m62.case.category.${camel(item.category)}`)}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge tone={LEVEL_TONE[item.level]}>{t(`m62.case.level.${camel(item.level)}`)}</Badge>
        <Badge tone={STATUS_TONE[item.status]}>{t(`m62.case.status.${camel(item.status)}`)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m62.case.openedAt", { time: time(item.openedAt) })}
      </p>
      {item.closedAt && (
        <p className="text-body-sm text-text-secondary">
          {t("m62.case.closedAt", { time: time(item.closedAt) })}
        </p>
      )}
      {item.externalReferenceLast4 && (
        <p className="text-body-sm text-text-secondary">
          {t("m62.case.externalRef", { last4: item.externalReferenceLast4 })}
        </p>
      )}
      <div className="pt-1">
        <UpdateCaseModal item={item} leadOptions={leadOptions} onNotice={onNotice} />
      </div>
    </li>
  );
}

function ChronologyList({
  item,
  onNotice,
}: {
  readonly item: SafeguardingCase;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const chronology = useSafeguardingChronology(item.id);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-semibold text-text-primary">
          {t("m62.case.chronologyHeading")}
        </h3>
        <AddChronologyModal item={item} onNotice={onNotice} />
      </div>
      {!chronology.data ? (
        <TimeQueryState query={chronology} />
      ) : chronology.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m62.case.chronologyHeading")} className="space-y-2">
          {chronology.data.items.map((entry) => (
            <ChronologyRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ChronologyRow({ entry }: { readonly entry: SafeguardingChronologyEntry }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-text-secondary">
          {formatDateTime(entry.at, { locale: safeLocale, timeZone })}
        </p>
        <Badge tone={ENTRY_TONE[entry.kind]}>{t(`m62.chronology.kind.${camel(entry.kind)}`)}</Badge>
      </div>
      <p className="text-body-sm">{entry.text}</p>
    </li>
  );
}
