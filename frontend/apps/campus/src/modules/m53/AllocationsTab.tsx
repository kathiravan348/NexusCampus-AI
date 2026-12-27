import { BedAllocationSchema, type BedAllocation } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useBedAllocations, useHostelBlocks, useHostelRooms } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM53Permission } from "./actionError";
import { AllocateBedDialog } from "./AllocationDialogs";
import { card } from "./BlocksTab";
import { EndAllocationDialog } from "./EndAllocationDialog";

const STATUS_TONE: Readonly<Record<BedAllocation["status"], "success" | "neutral">> = {
  active: "success",
  ended: "neutral",
};

/** Bed allocations (M53, `m53.hostel.read`). Server scopes rows; ended reason shows only when expanded. */
export function AllocationsTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const [status, setStatus] = useState<BedAllocation["status"] | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const allocationsFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(allocationsFilter));
  const allocations = useBedAllocations({ ...allocationsFilter, ...pageOf(paging) });
  const blocks = useHostelBlocks();
  const rooms = useHostelRooms();

  const roomLabelById = useMemo(() => {
    const blockNames = new Map((blocks.data?.items ?? []).map((b) => [b.id, b.name]));
    const map = new Map<string, { block: string; roomNumber: string }>();
    for (const room of rooms.data?.items ?? []) {
      map.set(room.id, {
        block: blockNames.get(room.blockId) ?? t("m53.block.unknown"),
        roomNumber: room.number,
      });
    }
    return map;
  }, [blocks.data, rooms.data, t]);

  const statusOptions = [
    { value: "", label: t("m53.filter.allStatuses") },
    ...BedAllocationSchema.shape.status.options.map((value) => ({
      value,
      label: t(`m53.allocation.status.${camel(value)}`),
    })),
  ];

  const sorted = allocations.data
    ? [...allocations.data.items].sort((a, b) => b.fromDate.localeCompare(a.fromDate))
    : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m53.tab.allocations")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <AllocateBedDialog
            blocks={blocks.data?.items ?? []}
            rooms={rooms.data?.items ?? []}
            onNotice={setNotice}
          />
          {canManage && !online && (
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
              setStatus(event.target.value as BedAllocation["status"] | "");
              setOpenId(null);
            }}
          />
        </div>
      </div>
      {!sorted ? (
        <TimeQueryState query={allocations} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m53.tab.allocations")} className="space-y-3">
          {sorted.map((row) => {
            const roomInfo = roomLabelById.get(row.roomId);
            const open = openId === row.id;
            return (
              <AllocationCard
                key={row.id}
                allocation={row}
                blockName={roomInfo?.block ?? t("m53.block.unknown")}
                roomLabel={
                  roomInfo
                    ? t("m53.room.number", { number: roomInfo.roomNumber })
                    : t("m53.room.unknown")
                }
                open={open}
                onToggle={() => setOpenId(open ? null : row.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
      <Pager state={paging} data={allocations.data} loading={allocations.isPlaceholderData} />
    </section>
  );
}

function AllocationCard({
  allocation,
  blockName,
  roomLabel,
  open,
  onToggle,
  onNotice,
}: {
  readonly allocation: BedAllocation;
  readonly blockName: string;
  readonly roomLabel: string;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const formatCalDate = useCalendarDate();
  const learnerName = usePatientName("learner", allocation.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{learnerName}</h3>
            <Badge tone={STATUS_TONE[allocation.status]}>
              {t(`m53.allocation.status.${camel(allocation.status)}`)}
            </Badge>
          </div>
          <p className="text-body-sm text-text-primary">
            {blockName} · {roomLabel} · {t("m53.allocation.bed", { number: allocation.bedNumber })}
          </p>
          <p className="text-body-sm text-text-secondary">
            {allocation.toDate === null
              ? t("m53.dates.from", { from: formatCalDate(allocation.fromDate) })
              : t("m53.dates.period", {
                  from: formatCalDate(allocation.fromDate),
                  to: formatCalDate(allocation.toDate),
                })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EndAllocationDialog allocation={allocation} onNotice={onNotice} />
          {allocation.status === "ended" && allocation.endedReason !== null && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="min-h-11"
              aria-expanded={open}
              onClick={onToggle}
            >
              {t(open ? "m53.allocation.hideReason" : "m53.allocation.showReason")}
            </Button>
          )}
        </div>
      </div>
      {open && allocation.endedReason !== null && (
        <p className="border-t border-border-default pt-2 text-body-sm text-text-secondary">
          {t("m53.allocation.endedReason", { reason: allocation.endedReason })}
        </p>
      )}
    </li>
  );
}
