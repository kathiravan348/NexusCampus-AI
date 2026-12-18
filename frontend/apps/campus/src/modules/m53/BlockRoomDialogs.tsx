import {
  HostelBlockInputSchema,
  HostelBlockSchema,
  HostelRoomInputSchema,
  type HostelBlock,
  type HostelRoom,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddBlock, useAddRoom, useTenant, useUpdateBlock, useUpdateRoom } from "@nexus/services";
import { Button, Input, Modal, Select, Switch } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { m53ErrorKey, serverFieldPaths, useM53Permission } from "./actionError";

type BlockField = "campusId" | "name" | "wardenStaffProfileIds";
type RoomField = "number" | "floor" | "beds";

function BlockForm({
  block,
  wardenOptions,
  onClose,
  onSuccess,
}: {
  readonly block?: HostelBlock;
  readonly wardenOptions: readonly { readonly id: string; readonly label: string }[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const tenant = useTenant();
  const addBlock = useAddBlock();
  const updateBlock = useUpdateBlock();
  const pending = addBlock.isPending || updateBlock.isPending;

  const campuses = useMemo(() => tenant.data?.campuses ?? [], [tenant.data]);
  const [campusId, setCampusId] = useState(block?.campusId ?? "");
  const [name, setName] = useState(block?.name ?? "");
  const [gender, setGender] = useState<HostelBlock["gender"]>(block?.gender ?? "mixed");
  const [wardens, setWardens] = useState<readonly string[]>(() =>
    block ? block.wardenStaffProfileIds : wardenOptions[0] ? [wardenOptions[0].id] : [],
  );
  const [active, setActive] = useState(block?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<BlockField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveCampusId = campusId || campuses[0]?.id || "";

  function toggleWarden(id: string) {
    setWardens((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].slice(0, 5),
    );
    setFieldErrors((prev) => ({ ...prev, wardenStaffProfileIds: undefined }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m53.action.offline");
    const errors: Partial<Record<BlockField, MessageKey>> = {};
    if (!effectiveCampusId) errors.campusId = "m53.block.form.campusRequired";
    if (name.trim().length === 0) errors.name = "m53.block.form.nameRequired";
    if (wardens.length === 0) errors.wardenStaffProfileIds = "m53.block.form.wardensRequired";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = HostelBlockInputSchema.safeParse({
      campusId: effectiveCampusId,
      name: name.trim(),
      gender,
      wardenStaffProfileIds: wardens,
      active,
    });
    if (!parsed.success) return setSubmitError("m53.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (block) {
        await updateBlock.mutateAsync({ blockId: block.id, input: parsed.data });
        onClose();
        onSuccess("m53.block.updated");
      } else {
        await addBlock.mutateAsync(parsed.data);
        onClose();
        onSuccess("m53.block.added");
      }
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: Partial<Record<BlockField, MessageKey>> = {};
      if (paths.has("campusId")) next.campusId = "m53.block.form.campusRequired";
      if (paths.has("name")) next.name = "m53.block.form.nameRequired";
      if (paths.has("wardenStaffProfileIds"))
        next.wardenStaffProfileIds = "m53.block.form.wardensRequired";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m53ErrorKey(err));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m53.block.form.campus")}
        options={campuses.map((c) => ({ value: c.id, label: c.name }))}
        value={effectiveCampusId}
        required
        className="min-h-11"
        onChange={(e) => setCampusId(e.target.value)}
        {...(fieldErrors.campusId ? { error: t(fieldErrors.campusId) } : {})}
      />
      <Input
        label={t("m53.block.form.name")}
        value={name}
        required
        className="min-h-11"
        onChange={(e) => setName(e.target.value)}
        {...(fieldErrors.name ? { error: t(fieldErrors.name) } : {})}
      />
      <Select
        label={t("m53.block.form.gender")}
        options={HostelBlockSchema.shape.gender.options.map((v) => ({
          value: v,
          label: t(`m53.block.gender.${camel(v)}`),
        }))}
        value={gender}
        className="min-h-11"
        onChange={(e) => setGender(e.target.value as HostelBlock["gender"])}
      />
      <fieldset className="space-y-1.5">
        <legend className="text-body-sm font-medium text-text-primary">
          {t("m53.block.form.wardens")}
        </legend>
        <div className="flex flex-wrap gap-3">
          {wardenOptions.map((option) => (
            <label
              key={option.id}
              className="flex min-h-11 items-center gap-2 text-body-sm text-text-primary"
            >
              <input
                type="checkbox"
                checked={wardens.includes(option.id)}
                onChange={() => toggleWarden(option.id)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        {fieldErrors.wardenStaffProfileIds && (
          <p role="alert" className="text-body-sm text-danger-text">
            {t(fieldErrors.wardenStaffProfileIds)}
          </p>
        )}
      </fieldset>
      <div className="flex min-h-11 items-center">
        <Switch label={t("m53.action.active")} checked={active} onCheckedChange={setActive} />
      </div>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m53.action.saving") : t("m53.block.form.save")}
        </Button>
      </div>
    </form>
  );
}

function RoomForm({
  blockId,
  room,
  onClose,
  onSuccess,
}: {
  readonly blockId: string;
  readonly room?: HostelRoom;
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const addRoom = useAddRoom();
  const updateRoom = useUpdateRoom();
  const pending = addRoom.isPending || updateRoom.isPending;

  const [number, setNumber] = useState(room?.number ?? "");
  const [floor, setFloor] = useState(String(room?.floor ?? 0));
  const [beds, setBeds] = useState(String(room?.beds ?? 2));
  const [accessible, setAccessible] = useState(room?.accessible ?? false);
  const [active, setActive] = useState(room?.active ?? true);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<RoomField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m53.action.offline");
    const errors: Partial<Record<RoomField, MessageKey>> = {};
    const floorNum = /^-?\d+$/.test(floor.trim()) ? Number(floor.trim()) : NaN;
    const bedsNum = /^\d+$/.test(beds.trim()) ? Number(beds.trim()) : NaN;
    if (number.trim().length === 0) errors.number = "m53.room.form.numberRequired";
    if (!Number.isInteger(floorNum) || floorNum < -2 || floorNum > 50)
      errors.floor = "m53.room.form.floorInvalid";
    if (!Number.isInteger(bedsNum) || bedsNum < 1 || bedsNum > 12)
      errors.beds = "m53.room.form.bedsInvalid";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = HostelRoomInputSchema.safeParse({
      blockId: room?.blockId ?? blockId,
      number: number.trim(),
      floor: floorNum,
      beds: bedsNum,
      accessible,
      active,
    });
    if (!parsed.success) return setSubmitError("m53.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      if (room) {
        await updateRoom.mutateAsync({ roomId: room.id, input: parsed.data });
        onClose();
        onSuccess("m53.room.updated");
      } else {
        await addRoom.mutateAsync(parsed.data);
        onClose();
        onSuccess("m53.room.added");
      }
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: Partial<Record<RoomField, MessageKey>> = {};
      if (paths.has("number")) next.number = "m53.room.form.numberRequired";
      if (paths.has("floor")) next.floor = "m53.room.form.floorInvalid";
      if (paths.has("beds")) next.beds = "m53.room.form.bedsInvalid";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m53ErrorKey(err, { conflictKey: "m53.room.conflict" }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Input
        label={t("m53.room.form.number")}
        value={number}
        required
        className="min-h-11"
        onChange={(e) => setNumber(e.target.value)}
        {...(fieldErrors.number ? { error: t(fieldErrors.number) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="text"
          inputMode="numeric"
          label={t("m53.room.form.floor")}
          value={floor}
          required
          className="min-h-11"
          onChange={(e) => setFloor(e.target.value)}
          {...(fieldErrors.floor ? { error: t(fieldErrors.floor) } : {})}
        />
        <Input
          type="text"
          inputMode="numeric"
          label={t("m53.room.form.beds")}
          value={beds}
          required
          className="min-h-11"
          onChange={(e) => setBeds(e.target.value)}
          {...(fieldErrors.beds ? { error: t(fieldErrors.beds) } : {})}
        />
      </div>
      <div className="flex flex-wrap gap-4">
        <div className="flex min-h-11 items-center">
          <Switch
            label={t("m53.room.form.accessible")}
            checked={accessible}
            onCheckedChange={setAccessible}
          />
        </div>
        <div className="flex min-h-11 items-center">
          <Switch label={t("m53.action.active")} checked={active} onCheckedChange={setActive} />
        </div>
      </div>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" className="min-h-11" disabled={pending} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" variant="primary" className="min-h-11" disabled={!online || pending}>
          {pending ? t("m53.action.saving") : t("m53.room.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only add / edit hostel block dialog (`m53.hostel.manage`). */
export function BlockDialog({
  block,
  wardenOptions,
  onNotice,
}: {
  readonly block?: HostelBlock;
  readonly wardenOptions: readonly { readonly id: string; readonly label: string }[];
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          type="button"
          variant={block ? "secondary" : "primary"}
          size={block ? "sm" : "md"}
          className="min-h-11"
          disabled={!online}
        >
          {t(block ? "m53.action.edit" : "m53.block.add")}
        </Button>
      }
      title={t(block ? "m53.block.editTitle" : "m53.block.addTitle")}
    >
      {open && (
        <BlockForm
          {...(block ? { block } : {})}
          wardenOptions={wardenOptions}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}

/** Online-only add / edit hostel room dialog (`m53.hostel.manage`). */
export function RoomDialog({
  blockId,
  room,
  onNotice,
}: {
  readonly blockId: string;
  readonly room?: HostelRoom;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const [open, setOpen] = useState(false);

  if (!canManage) return null;

  return (
    <Modal
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button type="button" variant="secondary" size="sm" className="min-h-11" disabled={!online}>
          {t(room ? "m53.action.edit" : "m53.room.add")}
        </Button>
      }
      title={t(room ? "m53.room.editTitle" : "m53.room.addTitle")}
    >
      {open && (
        <RoomForm
          blockId={blockId}
          {...(room ? { room } : {})}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}
