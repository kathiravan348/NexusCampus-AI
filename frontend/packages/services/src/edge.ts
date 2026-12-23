import { useSyncExternalStore } from "react";

/**
 * A campus server (M79, D301) marks what it answers itself while the internet is away: `copy` (kept data, with its
 * age), `held` (it keeps the change and sends it on later) or `offline` (this needs the internet).
 */
export const EDGE_HEADER = "X-Nexus-Edge";

let copyAt: string | null = null;
const listeners = new Set<() => void>();

/** Called with every real answer: one without the mark means the main server is reachable again. */
export function noteEdge(headers: Headers): "copy" | "held" | "offline" | null {
  const mark = headers.get(EDGE_HEADER);
  const known = mark === "copy" || mark === "held" || mark === "offline" ? mark : null;
  // A held change or a refusal says nothing about the age of what is on the screen.
  const next = known === null ? null : (headers.get(`${EDGE_HEADER}-At`) ?? copyAt);
  if (next !== copyAt) {
    copyAt = next;
    listeners.forEach((listener) => listener());
  }
  return known;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** When the data on the screen was kept by the campus server; `null` while it comes from the main server. */
export function useEdgeCopyTime(): string | null {
  return useSyncExternalStore(subscribe, () => copyAt);
}
