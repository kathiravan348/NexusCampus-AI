import {
  BedAllocationEndInputSchema,
  BedAllocationInputSchema,
  type BedAllocation,
  type HostelBlock,
  type HostelRoom,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useAllocateBed, useEndAllocation, useLearners, usePeople } from "@nexus/services";
import { Button, Input, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { dayIn } from "../m41/SessionSchedule";
import { m53ErrorKey, serverFieldPaths, useM53Permission } from "./actionError";

type AllocField = "roomId" | "bedNumber" | "learnerId" | "fromDate" | "toDate";

function AllocateBedForm({
  blocks,
  rooms,
  onClose,
  onSuccess,
}: {
  readonly blocks: readonly HostelBlock[];
  readonly rooms: readonly HostelRoom[];
  readonly onClose: () => void;
  readonly onSuccess: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const { timeZone } = useRuntime();
  const today = dayIn(timeZone, new Date());
  const learners = useLearners();
  const people = usePeople();
  const allocate = useAllocateBed();

  const roomOptions = useMemo(() => {
    const activeBlockNames = new Map(blocks.filter((b) => b.active).map((b) => [b.id, b.name]));
    return rooms
      .filter((r) => r.active && activeBlockNames.has(r.blockId))
      .sort((a, b) => a.number.localeCompare(b.number))
      .map((r) => ({
        room: r,
        value: r.id,
        label: `${activeBlockNames.get(r.blockId) ?? t("m53.block.unknown")} — ${t("m53.room.number", { number: r.number })}`,
      }));
  }, [blocks, rooms, t]);

  const learnerOptions = useMemo(() => {
    const byPerson = new Map(
      (people.data?.items ?? []).map((p) => [p.id, p.preferredName ?? p.legalName]),
    );
    return (learners.data?.items ?? []).map((l) => ({
      value: l.id,
      label: byPerson.get(l.personId) ?? t("m61.patient.learner"),
    }));
  }, [learners.data, people.data, t]);

  const [roomId, setRoomId] = useState("");
  const [bedNumber, setBedNumber] = useState("1");
  const [learnerId, setLearnerId] = useState("");
  const [fromDate, setFromDate] = useState(today);
  const [toDate, setToDate] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<AllocField, MessageKey>>>({});
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveRoomId = roomId || roomOptions[0]?.value || "";
  const selectedRoom = roomOptions.find((r) => r.value === effectiveRoomId)?.room ?? null;
  const maxBeds = selectedRoom?.beds ?? 1;
  const bedOptions = Array.from({ length: maxBeds }, (_, i) => ({
    value: String(i + 1),
    label: t("m53.allocation.bed", { number: i + 1 }),
  }));
  const effectiveBed = Number(bedNumber) >= 1 && Number(bedNumber) <= maxBeds ? bedNumber : "1";
  const effectiveLearnerId = learnerId || learnerOptions[0]?.value || "";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m53.action.offline");
    const errors: Partial<Record<AllocField, MessageKey>> = {};
    const bedNum = Number(effectiveBed);
    if (!effectiveRoomId) errors.roomId = "m53.allocation.form.roomRequired";
    if (!Number.isInteger(bedNum) || bedNum < 1 || bedNum > maxBeds)
      errors.bedNumber = "m53.allocation.form.bedInvalid";
    if (!effectiveLearnerId) errors.learnerId = "m53.allocation.form.learnerRequired";
    if (!fromDate) errors.fromDate = "m53.allocation.form.fromDateRequired";
    if (toDate !== "" && fromDate !== "" && toDate < fromDate)
      errors.toDate = "m53.allocation.form.toDateInvalid";
    if (Object.keys(errors).length > 0) return (setFieldErrors(errors), setSubmitError(null));

    const parsed = BedAllocationInputSchema.safeParse({
      roomId: effectiveRoomId,
      bedNumber: bedNum,
      learnerId: effectiveLearnerId,
      fromDate,
      toDate: toDate === "" ? null : toDate,
    });
    if (!parsed.success) return setSubmitError("m53.action.invalid");

    setFieldErrors({});
    setSubmitError(null);
    try {
      await allocate.mutateAsync(parsed.data);
      onClose();
      onSuccess("m53.allocation.added");
    } catch (err) {
      const paths = serverFieldPaths(err);
      const next: Partial<Record<AllocField, MessageKey>> = {};
      if (paths.has("roomId")) next.roomId = "m53.allocation.form.roomRequired";
      if (paths.has("bedNumber")) next.bedNumber = "m53.allocation.form.bedInvalid";
      if (paths.has("learnerId")) next.learnerId = "m53.allocation.form.learnerRequired";
      if (paths.has("fromDate")) next.fromDate = "m53.allocation.form.fromDateRequired";
      if (paths.has("toDate")) next.toDate = "m53.allocation.form.toDateInvalid";
      if (Object.keys(next).length > 0) return (setFieldErrors(next), setSubmitError(null));
      setSubmitError(m53ErrorKey(err, { conflictKey: "m53.allocation.conflict" }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m53.allocation.form.room")}
        options={roomOptions.map(({ value, label }) => ({ value, label }))}
        value={effectiveRoomId}
        required
        className="min-h-11"
        onChange={(e) => (setRoomId(e.target.value), setBedNumber("1"))}
        {...(fieldErrors.roomId ? { error: t(fieldErrors.roomId) } : {})}
      />
      <Select
        label={t("m53.allocation.form.bedNumber")}
        options={bedOptions}
        value={effectiveBed}
        required
        className="min-h-11"
        onChange={(e) => setBedNumber(e.target.value)}
        {...(fieldErrors.bedNumber ? { error: t(fieldErrors.bedNumber) } : {})}
      />
      <Select
        label={t("m53.allocation.form.learner")}
        options={learnerOptions}
        value={effectiveLearnerId}
        required
        className="min-h-11"
        onChange={(e) => setLearnerId(e.target.value)}
        {...(fieldErrors.learnerId ? { error: t(fieldErrors.learnerId) } : {})}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          type="date"
          label={t("m53.allocation.form.fromDate")}
          value={fromDate}
          required
          className="min-h-11"
          onChange={(e) => setFromDate(e.target.value)}
          {...(fieldErrors.fromDate ? { error: t(fieldErrors.fromDate) } : {})}
        />
        <Input
          type="date"
          label={t("m53.allocation.form.toDate")}
          value={toDate}
          className="min-h-11"
          onChange={(e) => setToDate(e.target.value)}
          {...(fieldErrors.toDate ? { error: t(fieldErrors.toDate) } : {})}
        />
      </div>
      {submitError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(submitError)}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button
          variant="secondary"
          className="min-h-11"
          disabled={allocate.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={!online || allocate.isPending}
        >
          {allocate.isPending ? t("m53.action.saving") : t("m53.allocation.form.save")}
        </Button>
      </div>
    </form>
  );
}

/** Online-only allocate bed dialog (`m53.hostel.manage`). */
export function AllocateBedDialog({
  blocks,
  rooms,
  onNotice,
}: {
  readonly blocks: readonly HostelBlock[];
  readonly rooms: readonly HostelRoom[];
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
        <Button type="button" variant="primary" className="min-h-11" disabled={!online}>
          {t("m53.allocation.add")}
        </Button>
      }
      title={t("m53.allocation.addTitle")}
    >
      {open && (
        <AllocateBedForm
          blocks={blocks}
          rooms={rooms}
          onClose={() => setOpen(false)}
          onSuccess={onNotice}
        />
      )}
    </Modal>
  );
}

/** Online-only end bed allocation confirmation dialog (`m53.hostel.manage`, active allocations only). */
export function EndAllocationDialog({
  allocation,
  onNotice,
}: {
  readonly allocation: BedAllocation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const endAllocation = useEndAllocation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  if (!canManage || allocation.status !== "active") return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!online) return setSubmitError("m53.action.offline");
    const trimmed = reason.trim();
    if (trimmed.length === 0)
      return (setReasonError("m53.allocation.endReasonRequired"), setSubmitError(null));
    const parsed = BedAllocationEndInputSchema.safeParse({ endedReason: trimmed });
    if (!parsed.success) return setSubmitError("m53.action.invalid");
    setReasonError(null);
    setSubmitError(null);
    try {
      await endAllocation.mutateAsync({ allocationId: allocation.id, input: parsed.data });
      setOpen(false);
      setReason("");
      onNotice("m53.allocation.ended");
    } catch (err) {
      const paths = serverFieldPaths(err);
      if (paths.has("endedReason")) {
        setReasonError("m53.allocation.endReasonRequired");
        return;
      }
      setSubmitError(m53ErrorKey(err));
    }
  }

  return (
    <Modal
      open={open}
      onOpenChange={(next) => (setOpen(next), setReasonError(null), setSubmitError(null))}
      trigger={
        <Button type="button" variant="danger" size="sm" className="min-h-11" disabled={!online}>
          {t("m53.allocation.end")}
        </Button>
      }
      title={t("m53.allocation.endTitle")}
      description={t("m53.allocation.endDescription")}
    >
      {open && (
        <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <Input
            label={t("m53.allocation.endReason")}
            value={reason}
            required
            className="min-h-11"
            onChange={(e) => setReason(e.target.value)}
            {...(reasonError ? { error: t(reasonError) } : {})}
          />
          {submitError && (
            <p role="alert" className="text-body-sm text-danger-text">
              {t(submitError)}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={endAllocation.isPending}
              onClick={() => setOpen(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              variant="danger"
              className="min-h-11"
              disabled={!online || endAllocation.isPending}
            >
              {endAllocation.isPending ? t("m53.action.saving") : t("m53.allocation.endConfirm")}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
