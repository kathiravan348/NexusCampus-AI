import { StockCountLineInputSchema } from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import { listOutbox, subscribeOutbox } from "@nexus/offline";
import { ApiRequestError, useServices } from "@nexus/services";
import { useEffect, useRef, useState } from "react";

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
  const [pending, setPending] = useState<{
    tenantId: string;
    userId: string;
    lines: ReadonlyMap<string, ReadonlySet<string>>;
  } | null>(null);
  const tenantId = scope?.tenantId;
  const userId = scope?.userId;

  useEffect(() => {
    if (!enabled || !tenantId || !userId) return;
    const activeScope = { tenantId, userId };
    let latest = 0;
    const refresh = async () => {
      const request = ++latest;
      try {
        const entries = await listOutbox(db, activeScope);
        if (request !== latest) return;
        const lines = new Map<string, Set<string>>();
        for (const entry of entries) {
          if (entry.moduleId !== "M57" || entry.operation !== "stock.countLine") continue;
          const parsed = StockCountLineInputSchema.safeParse(entry.payload);
          if (!parsed.success) continue;
          const { stockCountId, stockItemId } = parsed.data;
          const items = lines.get(stockCountId) ?? new Set<string>();
          items.add(stockItemId);
          lines.set(stockCountId, items);
        }
        setPending({ ...activeScope, lines });
      } catch {
        if (request === latest) setPending(null);
      }
    };
    const unsubscribe = subscribeOutbox(db, activeScope, () => void refresh());
    void refresh();
    return () => {
      latest += 1;
      unsubscribe();
    };
  }, [db, enabled, tenantId, userId]);

  function markQueued(countId: string, itemId: string) {
    if (!tenantId || !userId) return;
    setPending((current) => {
      const lines = new Map(
        current?.tenantId === tenantId && current.userId === userId ? current.lines : [],
      );
      lines.set(countId, new Set([...(lines.get(countId) ?? []), itemId]));
      return { tenantId, userId, lines };
    });
  }

  const lines =
    pending?.tenantId === tenantId && pending?.userId === userId ? (pending?.lines ?? null) : null;
  return { lines, markQueued };
}
