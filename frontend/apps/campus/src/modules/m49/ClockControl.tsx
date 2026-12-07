import type { StaffClockEvent, StaffClockEventInput } from "@nexus/contracts";
import { isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import { useRecordClockEvent, useServices } from "@nexus/services";
import { Button } from "@nexus/ui-core";
import { useEffect, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { m49ErrorKey, useM49Permission } from "./actionError";

const CLOCK_OPERATION = "clock.record";

type ClockNotice =
  | {
      readonly kind: "queued";
      readonly clientId: string;
      readonly clockKind: StaffClockEventInput["kind"];
      readonly at: string;
    }
  | {
      readonly kind: "sent";
      readonly clockKind: StaffClockEventInput["kind"];
      readonly at: string;
    };

function formatClockTime(instant: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeStyle: "short",
    timeZone,
  }).format(new Date(instant));
}

function usePendingClockEvents(): readonly StaffClockEventInput[] {
  const { db, scope } = useServices();
  const [pending, setPending] = useState<readonly StaffClockEventInput[]>([]);

  useEffect(() => {
    if (!scope) {
      setPending([]);
      return;
    }
    let active = true;
    const load = () => {
      void listOutbox(db, scope)
        .then((entries) => {
          if (!active) return;
          setPending(
            entries
              .filter(
                (entry) =>
                  entry.moduleId === "M49" &&
                  entry.operation === CLOCK_OPERATION &&
                  (entry.status === "pending" || entry.status === "syncing"),
              )
              .map((entry) => entry.payload as StaffClockEventInput),
          );
        })
        .catch(() => undefined);
    };
    load();
    const unsubscribe = subscribeOutbox(db, scope, load);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [db, scope]);

  return pending;
}

export interface ClockControlProps {
  readonly events: readonly StaffClockEvent[];
  readonly isOwn: boolean;
  readonly ownStaffProfileId: string | null;
  readonly loading: boolean;
}

/**
 * Own-records L2 clock-in / clock-out button (`m49.attendance.clock`). Hidden while another staff
 * member is picked. Works offline through the outbox and announces time-only status (V-7).
 */
export function ClockControl({ events, isOwn, ownStaffProfileId, loading }: ClockControlProps) {
  const t = useText();
  const online = useOnline();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const canClock = useM49Permission("m49.attendance.clock");
  const record = useRecordClockEvent();
  const pending = usePendingClockEvents();
  const [notice, setNotice] = useState<ClockNotice | null>(null);
  const [errorKey, setErrorKey] = useState<MessageKey | null>(null);

  if (!canClock || !isOwn || ownStaffProfileId === null) return null;

  const savedClientIds = new Set(events.map((row) => row.clientId));
  const combined: readonly { readonly kind: "in" | "out"; readonly at: string }[] = [
    ...pending.filter((item) => !savedClientIds.has(item.clientId)),
    ...events,
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const nextKind: StaffClockEventInput["kind"] = combined[0]?.kind === "in" ? "out" : "in";
  const waitingForEvents = loading && online;

  async function handleClock() {
    setErrorKey(null);
    const payload: StaffClockEventInput = {
      clientId: globalThis.crypto.randomUUID(),
      kind: nextKind,
      at: new Date().toISOString(),
      method: "app",
      deviceId: null,
    };
    try {
      const result = await record.mutateAsync(payload);
      if (result.queued) {
        setNotice({
          kind: "queued",
          clientId: payload.clientId,
          clockKind: payload.kind,
          at: payload.at,
        });
      } else {
        setNotice({
          kind: "sent",
          clockKind: result.data.kind,
          at: result.data.at,
        });
      }
    } catch (err) {
      setNotice(null);
      setErrorKey(m49ErrorKey(err, "m49.clock.conflict", { allowOffline: true }));
    }
  }

  let statusText: string | null = null;
  if (notice?.kind === "sent") {
    statusText = t(notice.clockKind === "in" ? "m49.clock.clockedInAt" : "m49.clock.clockedOutAt", {
      time: formatClockTime(notice.at, safe, timeZone),
    });
  } else if (notice?.kind === "queued") {
    const synced = events.find((row) => row.clientId === notice.clientId);
    statusText = synced
      ? t(synced.kind === "in" ? "m49.clock.clockedInAt" : "m49.clock.clockedOutAt", {
          time: formatClockTime(synced.at, safe, timeZone),
        })
      : t("m49.clock.queued");
  } else if (pending.length > 0) {
    statusText = t("m49.clock.queued");
  }

  return (
    <div className="min-w-0 space-y-2 rounded-lg border border-border-default bg-bg-surface p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          className="min-h-11"
          disabled={record.isPending || waitingForEvents}
          onClick={() => void handleClock()}
        >
          {record.isPending
            ? t("m49.clock.recording")
            : t(nextKind === "in" ? "m49.clock.clockIn" : "m49.clock.clockOut")}
        </Button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {statusText && (
          <p role="status" className="text-body-sm text-text-primary">
            {statusText}
          </p>
        )}
      </div>
      {errorKey && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(errorKey)}
        </p>
      )}
    </div>
  );
}
