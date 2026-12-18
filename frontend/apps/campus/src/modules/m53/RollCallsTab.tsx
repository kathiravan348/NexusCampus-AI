import {
  RollCallKindSchema,
  type HostelBlock,
  type RollCall,
  type RollCallKind,
  type RollCallMark,
  type RollCallStatus,
} from "@nexus/contracts";
import { formatDateTime, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useHostelBlocks, useRollCallMarks, useRollCalls } from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./BlocksTab";

const MARK_TONE: Readonly<Record<RollCallStatus, "success" | "danger" | "info" | "warning">> = {
  present: "success",
  absent: "danger",
  on_leave: "info",
  sick_bay: "warning",
};

/** Hostel roll calls and append-only marks (M53, `m53.hostel.manage` or `m53.rollcall.record`). */
export function RollCallsTab({ canReadBlocks }: { readonly canReadBlocks: boolean }) {
  return canReadBlocks ? <RollCallsWithBlocks /> : <RollCallsContent blocks={[]} />;
}

function RollCallsWithBlocks() {
  const blocks = useHostelBlocks();
  return <RollCallsContent blocks={blocks.data?.items ?? []} />;
}

function RollCallsContent({ blocks }: { readonly blocks: readonly HostelBlock[] }) {
  const t = useText();
  const [blockId, setBlockId] = useState("");
  const [kind, setKind] = useState<RollCallKind | "">("");
  const [date, setDate] = useState("");
  const [openCallId, setOpenCallId] = useState<string | null>(null);

  const rollCalls = useRollCalls({
    ...(blockId === "" ? {} : { blockId }),
    ...(kind === "" ? {} : { kind }),
    ...(date === "" ? {} : { date }),
  });
  const staffName = useStaffName();

  const blockNames = useMemo(() => new Map(blocks.map((b) => [b.id, b.name])), [blocks]);

  const blockOptions = [
    { value: "", label: t("m53.filter.allBlocks") },
    ...[...blocks]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((b) => ({ value: b.id, label: b.name })),
  ];

  const kindOptions = [
    { value: "", label: t("m53.filter.allKinds") },
    ...RollCallKindSchema.options.map((value) => ({
      value,
      label: t(`m53.rollCall.kind.${camel(value)}`),
    })),
  ];

  const sorted = rollCalls.data
    ? [...rollCalls.data.items].sort((a, b) => Date.parse(b.takenAt) - Date.parse(a.takenAt))
    : null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m53.tab.rollCalls")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        {blocks.length > 0 && (
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m53.filter.block")}
              options={blockOptions}
              value={blockId}
              onChange={(event) => {
                setBlockId(event.target.value);
                setOpenCallId(null);
              }}
            />
          </div>
        )}
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m53.filter.kind")}
            options={kindOptions}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as RollCallKind | "");
              setOpenCallId(null);
            }}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Input
            type="date"
            label={t("m53.filter.date")}
            value={date}
            className="min-h-11"
            onChange={(event) => {
              setDate(event.target.value);
              setOpenCallId(null);
            }}
          />
        </div>
      </div>
      {!sorted ? (
        <TimeQueryState query={rollCalls} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m53.tab.rollCalls")} className="space-y-3">
          {sorted.map((call) => {
            const open = openCallId === call.id;
            return (
              <RollCallCard
                key={call.id}
                call={call}
                blockName={blockNames.get(call.blockId) ?? t("m53.block.unknown")}
                takerName={staffName(call.takenByStaffProfileId)}
                open={open}
                onToggle={() => setOpenCallId(open ? null : call.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RollCallCard({
  call,
  blockName,
  takerName,
  open,
  onToggle,
}: {
  readonly call: RollCall;
  readonly blockName: string;
  readonly takerName: string;
  readonly open: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{blockName}</h3>
            <Badge tone="neutral">{t(`m53.rollCall.kind.${camel(call.kind)}`)}</Badge>
          </div>
          <p className="text-body-sm text-text-secondary">
            {formatDateTime(call.takenAt, { locale: safeLocale, timeZone })}
          </p>
          <p className="text-body-sm text-text-secondary">
            {t("m53.rollCall.takenBy", { name: takerName })}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={open}
          onClick={onToggle}
        >
          {t(open ? "m53.rollCall.hideMarks" : "m53.rollCall.showMarks")}
        </Button>
      </div>
      {open && <RollCallMarksList rollCallId={call.id} />}
    </li>
  );
}

function RollCallMarksList({ rollCallId }: { readonly rollCallId: string }) {
  const t = useText();
  const marks = useRollCallMarks(rollCallId);

  if (!marks.data) return <TimeQueryState query={marks} />;
  const ordered = [...marks.data.items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (ordered.length === 0) return <EmptyState title={t("common.empty")} />;

  const seenLearners = new Set<string>();
  const rows = ordered.map((mark) => {
    const isCorrection = seenLearners.has(mark.learnerId);
    seenLearners.add(mark.learnerId);
    return { mark, isCorrection };
  });

  return (
    <ol
      aria-label={t("m53.rollCall.marksHeading")}
      className="space-y-2 border-t border-border-default pt-2"
    >
      {rows.map(({ mark, isCorrection }) => (
        <RollCallMarkRow key={mark.id} mark={mark} isCorrection={isCorrection} />
      ))}
    </ol>
  );
}

function RollCallMarkRow({
  mark,
  isCorrection,
}: {
  readonly mark: RollCallMark;
  readonly isCorrection: boolean;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", mark.learnerId);

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text-primary">{learnerName}</span>
        <Badge tone={MARK_TONE[mark.status]}>
          {t(`m53.rollCall.status.${camel(mark.status)}`)}
        </Badge>
        {isCorrection && <Badge tone="warning">{t("m53.badge.correction")}</Badge>}
      </div>
      <span className="text-text-secondary">
        {formatDateTime(mark.at, { locale: safeLocale, timeZone })}
      </span>
    </li>
  );
}
