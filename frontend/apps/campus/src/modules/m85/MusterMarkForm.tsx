import { MusterEntryInputSchema, type MusterEntry } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import type { useRecordMusterEntry } from "@nexus/services";
import { Button, Input } from "@nexus/ui-core";
import { useState } from "react";
import { camel } from "../m38/SupportPlanList";
import { m85ErrorKey, useM85Permission } from "./EventsTab";

export type MusterRecordMutation = ReturnType<typeof useRecordMusterEntry>;

/** `released` is never offered here: it follows a reunification release. No free-text injury field (M61). */
const MARK_STATUSES = ["safe", "missing", "injured", "off_site"] as const;
type MarkStatus = (typeof MARK_STATUSES)[number];

/**
 * L3 offline-capable muster roll mark controls (`m85.muster.record`).
 * Uses a fresh `clientId` per submit; never echoes person names or assembly points in notices (V-7).
 */
export function MusterMarkForm({
  entry,
  record,
  onNotice,
}: {
  readonly entry: MusterEntry;
  readonly record: MusterRecordMutation;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const canRecord = useM85Permission("m85.muster.record");
  const [assemblyPoint, setAssemblyPoint] = useState(entry.assemblyPoint ?? "");
  const [error, setError] = useState<MessageKey | null>(null);

  if (!canRecord) return null;

  async function mark(status: MarkStatus) {
    const parsed = MusterEntryInputSchema.safeParse({
      eventId: entry.eventId,
      personKind: entry.personKind,
      personRefId: entry.personRefId,
      status,
      assemblyPoint: assemblyPoint.trim() || null,
      at: new Date().toISOString(),
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
    });
    if (!parsed.success) {
      setError("m85.action.invalid");
      return;
    }
    setError(null);
    try {
      const result = await record.mutateAsync(parsed.data);
      onNotice(result.queued ? "m85.offline.queued" : "m85.muster.recorded");
    } catch (err) {
      setError(m85ErrorKey(err, { allowOffline: true }));
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="max-w-xs">
        <Input
          label={t("m85.muster.mark.assemblyPoint")}
          value={assemblyPoint}
          maxLength={60}
          className="min-h-11"
          onChange={(e) => {
            setAssemblyPoint(e.target.value);
            setError(null);
          }}
        />
      </div>
      <div role="group" aria-label={t("m85.muster.mark.statuses")} className="flex flex-wrap gap-2">
        {MARK_STATUSES.map((status) => (
          <Button
            key={status}
            variant={entry.status === status ? "primary" : "secondary"}
            aria-pressed={entry.status === status}
            className="min-h-11"
            disabled={record.isPending}
            onClick={() => void mark(status)}
          >
            {t(`m85.muster.status.${camel(status)}`)}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
    </div>
  );
}
