import type { HostelBlock, HostelRoom } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useHostelBlocks, useHostelRooms, useTenant } from "@nexus/services";
import { Badge, Button, EmptyState, Select, Switch } from "@nexus/ui-core";
import { useState } from "react";
import { camel } from "../m38/SupportPlanList";
import { useStaffName } from "../m41/SessionSchedule";
import { TimeQueryState } from "../m49/StaffPicker";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

/** Hostel blocks and rooms (M53, `m53.hostel.read`). Rooms load only when a block is expanded. */
export function BlocksTab({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const [campusId, setCampusId] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [selectedBlockId, setSelectedBlockId] = useState<string | null>(null);

  const tenant = useTenant();
  const blocks = useHostelBlocks({
    ...(campusId === "" ? {} : { campusId }),
    ...(canManage && includeInactive ? {} : { active: true }),
  });
  const staffName = useStaffName();

  const campusOptions = [
    { value: "", label: t("m53.filter.allCampuses") },
    ...(tenant.data?.campuses ?? []).map((campus) => ({
      value: campus.id,
      label: campus.name,
    })),
  ];

  const sorted = blocks.data
    ? [...blocks.data.items].sort((a, b) => a.name.localeCompare(b.name))
    : null;

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m53.tab.blocks")}</h2>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 max-w-xs flex-1">
          <Select
            label={t("m53.filter.campus")}
            options={campusOptions}
            value={campusId}
            onChange={(event) => {
              setCampusId(event.target.value);
              setSelectedBlockId(null);
            }}
          />
        </div>
        {canManage && (
          <div className="flex min-h-11 items-center">
            <Switch
              label={t("m53.filter.includeInactive")}
              checked={includeInactive}
              onCheckedChange={setIncludeInactive}
            />
          </div>
        )}
      </div>
      {!sorted ? (
        <TimeQueryState query={blocks} />
      ) : sorted.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m53.tab.blocks")} className="space-y-3">
          {sorted.map((block) => {
            const selected = selectedBlockId === block.id;
            const wardens = block.wardenStaffProfileIds.map(staffName).join(", ");
            return (
              <BlockCard
                key={block.id}
                block={block}
                wardens={wardens}
                canManage={canManage}
                includeInactive={includeInactive}
                selected={selected}
                onToggle={() => setSelectedBlockId(selected ? null : block.id)}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function BlockCard({
  block,
  wardens,
  canManage,
  includeInactive,
  selected,
  onToggle,
}: {
  readonly block: HostelBlock;
  readonly wardens: string;
  readonly canManage: boolean;
  readonly includeInactive: boolean;
  readonly selected: boolean;
  readonly onToggle: () => void;
}) {
  const t = useText();

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{block.name}</h3>
            <Badge tone="neutral">{t(`m53.block.gender.${camel(block.gender)}`)}</Badge>
            {canManage && !block.active && <Badge tone="warning">{t("m53.badge.inactive")}</Badge>}
          </div>
          <p className="text-body-sm text-text-secondary">
            {t("m53.block.wardens", { names: wardens })}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className="min-h-11"
          aria-expanded={selected}
          onClick={onToggle}
        >
          {t(selected ? "m53.block.hideRooms" : "m53.block.showRooms")}
        </Button>
      </div>
      {selected && (
        <BlockRooms blockId={block.id} canManage={canManage} includeInactive={includeInactive} />
      )}
    </li>
  );
}

function BlockRooms({
  blockId,
  canManage,
  includeInactive,
}: {
  readonly blockId: string;
  readonly canManage: boolean;
  readonly includeInactive: boolean;
}) {
  const t = useText();
  const rooms = useHostelRooms({
    blockId,
    ...(canManage && includeInactive ? {} : { active: true }),
  });

  if (!rooms.data) return <TimeQueryState query={rooms} />;
  const sorted = [...rooms.data.items].sort((a, b) => a.number.localeCompare(b.number));
  if (sorted.length === 0) return <EmptyState title={t("common.empty")} />;

  return (
    <ul aria-label={t("m53.block.roomsHeading")} className="grid gap-2 pt-2 sm:grid-cols-2">
      {sorted.map((room) => (
        <RoomRow key={room.id} room={room} canManage={canManage} />
      ))}
    </ul>
  );
}

function RoomRow({ room, canManage }: { readonly room: HostelRoom; readonly canManage: boolean }) {
  const t = useText();

  return (
    <li className="min-w-0 space-y-1 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text-primary">
          {t("m53.room.number", { number: room.number })}
        </span>
        {room.accessible && <Badge tone="info">{t("m53.badge.accessible")}</Badge>}
        {canManage && !room.active && <Badge tone="warning">{t("m53.badge.inactive")}</Badge>}
      </div>
      <div className="flex flex-wrap gap-3 text-text-secondary">
        <span>{t("m53.room.floor", { floor: room.floor })}</span>
        <span>{t("m53.room.beds", { count: room.beds })}</span>
      </div>
    </li>
  );
}
