import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useServices } from "@nexus/services";
import { useEffect, useRef, useState } from "react";
import { useOnline } from "../../app/RouteGuard";

export function m57ErrorKey(error: unknown, conflict: MessageKey): MessageKey {
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return conflict;
    if (error.status === 422) return "m57.action.invalid";
    if (error.status === 404) return "m57.action.notFound";
    if (error.status === 403) return "m57.action.forbidden";
  }
  return "common.error";
}

export function useInventoryWrite(conflict: MessageKey = "m57.action.conflict") {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function save(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(m57ErrorKey(cause, conflict));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { busy, error, setError, save };
}

export function formField(data: FormData, key: string) {
  return String(data.get(key) ?? "").trim();
}

export function formQuantity(value: string) {
  return value === "" ? NaN : Number(value);
}

export function usePendingCountLines(enabled: boolean) {
  const { db, scope } = useServices();
  const online = useOnline();
  const [hasQueued, setHasQueued] = useState<boolean | null>(null);
  const [knownLines, setKnownLines] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  const [revision, setRevision] = useState(0);
  const tenantId = scope?.tenantId;
  const userId = scope?.userId;

  useEffect(() => {
    if (!enabled || !db || !tenantId || !userId) return;
    let active = true;
    let retry = 0;
    const refresh = async () => {
      try {
        // Count and item IDs stay inside the sealed outbox payload.
        const queued = await db.outbox
          .filter(
            (entry) =>
              entry.tenantId === tenantId &&
              entry.userId === userId &&
              entry.moduleId === "M57" &&
              entry.operation === "stock.countLine",
          )
          .count();
        if (!active) return;
        setHasQueued(queued > 0);
        if (queued === 0) setKnownLines(new Map());
        if (queued > 0 && online) retry = window.setTimeout(() => void refresh(), 250);
      } catch {
        if (active) setHasQueued(null);
      }
    };
    void refresh();
    return () => {
      active = false;
      window.clearTimeout(retry);
    };
  }, [db, enabled, online, revision, tenantId, userId]);

  function markQueued(countId: string, itemId: string) {
    setHasQueued(true);
    setKnownLines((current) => {
      const next = new Map(current);
      next.set(countId, new Set([...(current.get(countId) ?? []), itemId]));
      return next;
    });
    setRevision((value) => value + 1);
  }

  return { hasQueued: db ? hasQueued : false, knownLines, markQueued };
}
