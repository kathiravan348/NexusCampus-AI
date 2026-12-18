import {
  RollCallKindSchema,
  type HostelBlock,
  type RollCall,
  type RollCallInput,
  type RollCallKind,
  type RollCallMark,
  type RollCallMarkInput,
  type RollCallStatus,
} from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  useBedAllocations,
  useHostelBlocks,
  useHostelRooms,
  useMe,
  useRollCallMarks,
  useRollCalls,
} from "@nexus/services";
import { Badge, Button, EmptyState, Input, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./BlocksTab";
import { RollCallMarkPanel, StartRollCallDialog } from "./RollCallForm";

const MARK_TONE: Readonly<Record<RollCallStatus, "success" | "danger" | "info" | "warning">> = {
  present: "success",
  absent: "danger",
  on_leave: "info",
  sick_bay: "warning",
};

const EMPTY_BOARDERS: ReadonlyMap<string, readonly string[]> = new Map();

/** Hostel roll calls and append-only marks (M53, `m53.hostel.manage` or `m53.rollcall.record`). */
export function RollCallsTab({ canReadBlocks }: { readonly canReadBlocks: boolean }) {
  return canReadBlocks ? (
    <RollCallsWithBlocks />
  ) : (
    <RollCallsContent blocks={[]} boardersByBlock={EMPTY_BOARDERS} />
  );
}

function RollCallsWithBlocks() {
  const blocks = useHostelBlocks();
  const rooms = useHostelRooms();
  const allocations = useBedAllocations({ status: "active" });

  const boardersByBlock = useMemo(() => {
    const blockByRoom = new Map((rooms.data?.items ?? []).map((r) => [r.id, r.blockId]));
    const byBlock = new Map<string, Set<string>>();
    for (const alloc of allocations.data?.items ?? []) {
      const bId = blockByRoom.get(alloc.roomId);
      if (!bId) continue;
      let set = byBlock.get(bId);
      if (!set) {
        set = new Set();
        byBlock.set(bId, set);
      }
      set.add(alloc.learnerId);
    }
    const result = new Map<string, readonly string[]>();
    for (const [bId, set] of byBlock) result.set(bId, [...set]);
    return result;
  }, [rooms.data, allocations.data]);

  return <RollCallsContent blocks={blocks.data?.items ?? []} boardersByBlock={boardersByBlock} />;
}

interface CallRow {
  readonly id: string;
  readonly blockId: string;
  readonly kind: RollCallKind;
  readonly takenAt: string;
  readonly takenByStaffProfileId: string;
  readonly localOnly: boolean;
}

function RollCallsContent({
  blocks,
  boardersByBlock,
}: {
  readonly blocks: readonly HostelBlock[];
  readonly boardersByBlock: ReadonlyMap<string, readonly string[]>;
}) {
  const t = useText();
  const me = useMe();
  const [blockId, setBlockId] = useState("");
  const [kind, setKind] = useState<RollCallKind | "">("");
  const [date, setDate] = useState("");
  const [openCallId, setOpenCallId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const [pendingCalls, setPendingCalls] = useState<readonly RollCallInput[]>([]);
  const [pendingMarks, setPendingMarks] = useState<
    Readonly<Record<string, readonly RollCallMarkInput[]>>
  >({});

  const rollCalls = useRollCalls({
    ...(blockId === "" ? {} : { blockId }),
    ...(kind === "" ? {} : { kind }),
    ...(date === "" ? {} : { date }),
  });
  const staffName = useStaffName();
  const ownStaffId =
    me.data?.roleProfiles.find((p) => p.kind === "staff" && p.status === "active")?.id ?? "";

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

  const sorted: readonly CallRow[] | null = useMemo(() => {
    if (!rollCalls.data && pendingCalls.length === 0) return null;
    const serverItems: readonly RollCall[] = rollCalls.data?.items ?? [];
    const serverClientIds = new Set(serverItems.map((c) => c.clientId));
    const serverIds = new Set(serverItems.map((c) => c.id));
    const localRows: CallRow[] = pendingCalls
      .filter((p) => !serverClientIds.has(p.clientId) && !serverIds.has(p.clientId))
      .filter((p) => (blockId === "" || p.blockId === blockId) && (kind === "" || p.kind === kind))
      .map((p) => ({
        id: p.clientId,
        blockId: p.blockId,
        kind: p.kind,
        takenAt: p.takenAt,
        takenByStaffProfileId: ownStaffId,
        localOnly: true,
      }));
    const merged: CallRow[] = [
      ...localRows,
      ...serverItems.map((c) => ({ ...c, localOnly: false })),
    ];
    return merged.sort((a, b) => Date.parse(b.takenAt) - Date.parse(a.takenAt));
  }, [rollCalls.data, pendingCalls, blockId, kind, ownStaffId]);

  function handleStarted(input: RollCallInput, queued: boolean) {
    if (queued) setPendingCalls((prev) => [input, ...prev]);
    setOpenCallId(input.clientId);
  }

  function handleMarked(input: RollCallMarkInput, queued: boolean) {
    if (!queued) return;
    setPendingMarks((prev) => ({
      ...prev,
      [input.rollCallId]: [...(prev[input.rollCallId] ?? []), input],
    }));
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m53.tab.rollCalls")}</h2>
        <StartRollCallDialog blocks={blocks} onStarted={handleStarted} onNotice={setNotice} />
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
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
                boarderIds={boardersByBlock.get(call.blockId) ?? []}
                queuedMarks={pendingMarks[call.id] ?? []}
                open={open}
                onToggle={() => setOpenCallId(open ? null : call.id)}
                onMarked={handleMarked}
                onNotice={setNotice}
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
  boarderIds,
  queuedMarks,
  open,
  onToggle,
  onMarked,
  onNotice,
}: {
  readonly call: CallRow;
  readonly blockName: string;
  readonly takerName: string;
  readonly boarderIds: readonly string[];
  readonly queuedMarks: readonly RollCallMarkInput[];
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onMarked: (input: RollCallMarkInput, queued: boolean) => void;
  readonly onNotice: (key: MessageKey) => void;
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
            {call.localOnly && <Badge tone="warning">{t("m53.rollCall.pendingSync")}</Badge>}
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
      {open && (
        <RollCallMarksList
          rollCallId={call.id}
          localOnly={call.localOnly}
          boarderIds={boarderIds}
          queuedMarks={queuedMarks}
          onMarked={onMarked}
          onNotice={onNotice}
        />
      )}
    </li>
  );
}

function RollCallMarksList({
  rollCallId,
  localOnly,
  boarderIds,
  queuedMarks,
  onMarked,
  onNotice,
}: {
  readonly rollCallId: string;
  readonly localOnly: boolean;
  readonly boarderIds: readonly string[];
  readonly queuedMarks: readonly RollCallMarkInput[];
  readonly onMarked: (input: RollCallMarkInput, queued: boolean) => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const marks = useRollCallMarks(localOnly ? null : rollCallId);

  const ordered = useMemo(() => {
    const serverItems: readonly RollCallMark[] = marks.data?.items ?? [];
    const seenClientIds = new Set(serverItems.map((m) => m.clientId));
    const localItems: RollCallMark[] = queuedMarks
      .filter((m) => !seenClientIds.has(m.clientId))
      .map((m) => ({ ...m, id: m.clientId, tenantId: "" }));
    return [...serverItems, ...localItems].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }, [marks.data, queuedMarks]);

  const latestByLearner = useMemo(() => {
    const map = new Map<string, RollCallStatus>();
    for (const mark of ordered) map.set(mark.learnerId, mark.status);
    return map;
  }, [ordered]);

  if (!localOnly && !marks.data && queuedMarks.length === 0) {
    return <TimeQueryState query={marks} />;
  }

  const seenLearners = new Set<string>();
  const rows = ordered.map((mark) => {
    const isCorrection = seenLearners.has(mark.learnerId);
    seenLearners.add(mark.learnerId);
    return { mark, isCorrection };
  });

  return (
    <div className="space-y-3">
      <RollCallMarkPanel
        rollCallId={rollCallId}
        boarderIds={boarderIds}
        latestByLearner={latestByLearner}
        onMarked={onMarked}
        onNotice={onNotice}
      />
      {rows.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ol
          aria-label={t("m53.rollCall.marksHeading")}
          className="space-y-2 border-t border-border-default pt-2"
        >
          {rows.map(({ mark, isCorrection }) => (
            <RollCallMarkRow key={mark.id} mark={mark} isCorrection={isCorrection} />
          ))}
        </ol>
      )}
    </div>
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
