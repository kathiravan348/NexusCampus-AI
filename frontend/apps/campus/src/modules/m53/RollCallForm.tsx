import {
  RollCallInputSchema,
  RollCallKindSchema,
  RollCallMarkInputSchema,
  RollCallStatusSchema,
  type HostelBlock,
  type RollCallInput,
  type RollCallKind,
  type RollCallMarkInput,
  type RollCallStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useMe, useRecordRollCallMark, useStartRollCall, useThisDeviceId } from "@nexus/services";
import { Badge, Button, Modal, Select } from "@nexus/ui-core";
import { useMemo, useState, type FormEvent } from "react";
import { camel } from "../m38/SupportPlanList";
import { usePatientName } from "../m61/usePatientName";
import { m53ErrorKey, useM53Permission } from "./actionError";

const STATUS_TONE: Readonly<Record<RollCallStatus, "success" | "danger" | "info" | "warning">> = {
  present: "success",
  absent: "danger",
  on_leave: "info",
  sick_bay: "warning",
};

function StartRollCallFields({
  blocks,
  deviceId,
  startRollCall,
  onClose,
  onStarted,
  onNotice,
}: {
  readonly blocks: readonly HostelBlock[];
  readonly deviceId: string;
  readonly startRollCall: ReturnType<typeof useStartRollCall>;
  readonly onClose: () => void;
  readonly onStarted: (input: RollCallInput, queued: boolean) => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const [blockId, setBlockId] = useState("");
  const [kind, setKind] = useState<RollCallKind>("night");
  const [blockError, setBlockError] = useState<MessageKey | null>(null);
  const [submitError, setSubmitError] = useState<MessageKey | null>(null);

  const effectiveBlockId = blockId || blocks[0]?.id || "";
  const blockOptions = blocks.map((b) => ({ value: b.id, label: b.name }));
  const kindOptions = RollCallKindSchema.options.map((v) => ({
    value: v,
    label: t(`m53.rollCall.kind.${camel(v)}`),
  }));

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!effectiveBlockId) {
      setBlockError("m53.rollCall.form.blockRequired");
      setSubmitError(null);
      return;
    }
    const parsed = RollCallInputSchema.safeParse({
      blockId: effectiveBlockId,
      kind,
      takenAt: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) {
      setSubmitError("m53.action.invalid");
      return;
    }
    setBlockError(null);
    setSubmitError(null);
    try {
      const outcome = await startRollCall.mutateAsync(parsed.data);
      onClose();
      onStarted(parsed.data, outcome.queued);
      onNotice(outcome.queued ? "m53.rollCall.queued" : "m53.rollCall.started");
    } catch (err) {
      setSubmitError(m53ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <form noValidate onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <Select
        label={t("m53.rollCall.form.block")}
        options={blockOptions}
        value={effectiveBlockId}
        required
        className="min-h-11"
        onChange={(e) => setBlockId(e.target.value)}
        {...(blockError ? { error: t(blockError) } : {})}
      />
      <Select
        label={t("m53.rollCall.form.kind")}
        options={kindOptions}
        value={kind}
        className="min-h-11"
        onChange={(e) => setKind(e.target.value as RollCallKind)}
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
          disabled={startRollCall.isPending}
          onClick={onClose}
        >
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          variant="primary"
          className="min-h-11"
          disabled={startRollCall.isPending || blocks.length === 0}
        >
          {startRollCall.isPending ? t("m53.action.saving") : t("m53.rollCall.form.submit")}
        </Button>
      </div>
    </form>
  );
}

/** L2 offline-capable start roll call trigger and modal (`m53.rollcall.record` or `m53.hostel.manage`). */
export function StartRollCallDialog({
  blocks,
  onStarted,
  onNotice,
}: {
  readonly blocks: readonly HostelBlock[];
  readonly onStarted: (input: RollCallInput, queued: boolean) => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const me = useMe();
  const canManage = useM53Permission("m53.hostel.manage");
  const canRollCall = useM53Permission("m53.rollcall.record");
  const canRecord = canManage || canRollCall;
  const deviceId = useThisDeviceId();
  const startRollCall = useStartRollCall();
  const [open, setOpen] = useState(false);

  const ownBlocks = useMemo(() => {
    const active = [...blocks].filter((b) => b.active).sort((a, b) => a.name.localeCompare(b.name));
    if (canManage) return active;
    const ownStaffIds = new Set(
      (me.data?.roleProfiles ?? [])
        .filter((p) => p.kind === "staff" && p.status === "active")
        .map((p) => p.id),
    );
    return active.filter((b) => b.wardenStaffProfileIds.some((id) => ownStaffIds.has(id)));
  }, [blocks, canManage, me.data]);

  if (!canRecord) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Modal
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button
            type="button"
            variant="primary"
            className="min-h-11"
            disabled={deviceId === null || ownBlocks.length === 0}
          >
            {t("m53.rollCall.start")}
          </Button>
        }
        title={t("m53.rollCall.startTitle")}
      >
        {open && deviceId !== null && (
          <StartRollCallFields
            blocks={ownBlocks}
            deviceId={deviceId}
            startRollCall={startRollCall}
            onClose={() => setOpen(false)}
            onStarted={onStarted}
            onNotice={onNotice}
          />
        )}
      </Modal>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m53.rollCall.deviceRequired")}</p>
      )}
    </div>
  );
}

function BoarderMarkRow({
  rollCallId,
  learnerId,
  latestStatus,
  deviceId,
  onMarked,
  onNotice,
}: {
  readonly rollCallId: string;
  readonly learnerId: string;
  readonly latestStatus: RollCallStatus | undefined;
  readonly deviceId: string | null;
  readonly onMarked: (input: RollCallMarkInput, queued: boolean) => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const learnerName = usePatientName("learner", learnerId);
  const recordMark = useRecordRollCallMark();
  const [status, setStatus] = useState<RollCallStatus>(latestStatus ?? "present");
  const [error, setError] = useState<MessageKey | null>(null);

  const statusOptions = RollCallStatusSchema.options.map((v) => ({
    value: v,
    label: t(`m53.rollCall.status.${camel(v)}`),
  }));

  async function handleMark() {
    if (deviceId === null) return;
    const parsed = RollCallMarkInputSchema.safeParse({
      rollCallId,
      learnerId,
      status,
      at: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId,
    });
    if (!parsed.success) {
      setError("m53.action.invalid");
      return;
    }
    setError(null);
    try {
      const outcome = await recordMark.mutateAsync(parsed.data);
      onMarked(parsed.data, outcome.queued);
      onNotice(outcome.queued ? "m53.rollCall.queued" : "m53.rollCall.markRecorded");
    } catch (err) {
      setError(m53ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <li className="space-y-1 rounded-md border border-border-default p-2.5 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-text-primary">{learnerName}</span>
          {latestStatus && (
            <Badge tone={STATUS_TONE[latestStatus]}>
              {t(`m53.rollCall.status.${camel(latestStatus)}`)}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Select
            label={t("m53.rollCall.markStatus")}
            options={statusOptions}
            value={status}
            className="min-h-11"
            onChange={(e) => setStatus(e.target.value as RollCallStatus)}
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="min-h-11"
            disabled={deviceId === null || recordMark.isPending}
            onClick={() => void handleMark()}
          >
            {t("m53.rollCall.mark")}
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </li>
  );
}

/** L2 append-only boarder marking panel inside an opened roll call (`m53.rollcall.record` or manager). */
export function RollCallMarkPanel({
  rollCallId,
  boarderIds,
  latestByLearner,
  onMarked,
  onNotice,
}: {
  readonly rollCallId: string;
  readonly boarderIds: readonly string[];
  readonly latestByLearner: ReadonlyMap<string, RollCallStatus>;
  readonly onMarked: (input: RollCallMarkInput, queued: boolean) => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canManage = useM53Permission("m53.hostel.manage");
  const canRollCall = useM53Permission("m53.rollcall.record");
  const canRecord = canManage || canRollCall;
  const deviceId = useThisDeviceId();

  if (!canRecord) return null;

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <h4 className="text-body-sm font-medium text-text-secondary">
        {t("m53.rollCall.boardersHeading")}
      </h4>
      {deviceId === null && (
        <p className="text-body-sm text-text-secondary">{t("m53.rollCall.deviceRequired")}</p>
      )}
      {boarderIds.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m53.rollCall.noBoarders")}</p>
      ) : (
        <ul aria-label={t("m53.rollCall.boardersHeading")} className="space-y-2">
          {boarderIds.map((learnerId) => (
            <BoarderMarkRow
              key={learnerId}
              rollCallId={rollCallId}
              learnerId={learnerId}
              latestStatus={latestByLearner.get(learnerId)}
              deviceId={deviceId}
              onMarked={onMarked}
              onNotice={onNotice}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
