import {
  RollCallMarkInputSchema,
  RollCallStatusSchema,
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
import { useRecordRollCallMark, useRollCallMarks, useThisDeviceId } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { m53ErrorKey, useM53Permission } from "./actionError";

const STATUS_TONE: Readonly<Record<RollCallStatus, "success" | "danger" | "info" | "warning">> = {
  present: "success",
  absent: "danger",
  on_leave: "info",
  sick_bay: "warning",
};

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

export function RollCallMarksList({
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
        <Badge tone={STATUS_TONE[mark.status]}>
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
