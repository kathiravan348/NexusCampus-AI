import { HostelRoomInputSchema, type HostelRoom } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAddRoom, useUpdateRoom } from "@nexus/services";
import { Button, Input, Modal, Switch } from "@nexus/ui-core";
import { useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { m53ErrorKey, serverFieldPaths, useM53Permission } from "./actionError";

type RoomField = "number" | "floor" | "beds";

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
