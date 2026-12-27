import {
  GateLogEntrySchema,
  GateRestrictionSchema,
  PAGE_SIZE_MAX,
  VisitorPassSchema,
  pageSchema,
  type GateLogEntry,
  type GateLogEntryInput,
  type GateRestrictionCreateInput,
  type GateRestrictionEndInput,
  type GateSubjectKind,
  type VisitorCheckInInput,
  type VisitorDenyInput,
  type VisitorPassCreateInput,
  type VisitorPassStatus,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

/** M60 visitors & gate reads (NEX-515) and writes (NEX-565). */

const all = { pageSize: PAGE_SIZE_MAX };
const VisitorPassPage = pageSchema(VisitorPassSchema);
const GateLogPage = pageSchema(GateLogEntrySchema);
const GateRestrictionPage = pageSchema(GateRestrictionSchema);

export interface VisitorPassFilters {
  readonly page?: number;
  readonly status?: VisitorPassStatus;
  readonly campusId?: string;
  /** UTC instants over `expectedFrom`. */
  readonly from?: string;
  readonly to?: string;
}

export interface GateLogFilters {
  readonly page?: number;
  readonly campusId?: string;
  readonly gateId?: string;
  readonly subjectKind?: GateSubjectKind;
  /** UTC instants over `at`. */
  readonly from?: string;
  readonly to?: string;
}

export interface GateRestrictionFilters {
  readonly learnerId?: string;
  /** Only restrictions with no end date or one not yet passed. */
  readonly active?: boolean;
}

export function useVisitorPasses(
  filters: VisitorPassFilters & Partial<PageAsked> = {},
  enabled = true,
) {
  return useScopedQuery(
    (s) => queryKeys.m60.visitorPasses(s, filters),
    (c, signal) => c.get("/visitor-passes", VisitorPassPage, { ...all, ...filters }, { signal }),
    enabled,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useVisitorPass(passId: string | null) {
  const path = `/visitor-passes/${encodeURIComponent(passId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m60.visitorPass(s, passId),
    (c, signal) => c.get(path, VisitorPassSchema, undefined, { signal }),
    passId !== null,
  );
}

export function useGateLog(filters: GateLogFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m60.gateLog(s, filters),
    (c, signal) => c.get("/gate-log", GateLogPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

/** Fetch a fresh register only on request. Never silently truncate or combine moving pages. */
export function useGateRegister() {
  const { client } = useServices();
  return async (filters: Omit<GateLogFilters, "page">, signal: AbortSignal) => {
    const rows = new Map<string, GateLogEntry>();
    let total: number | undefined;
    for (let page = 1; ; page++) {
      const result = await client.get(
        "/gate-log",
        GateLogPage,
        { ...all, ...filters, page },
        { signal },
      );
      total ??= result.total;
      if (
        total !== result.total ||
        result.page !== page ||
        (result.items.length === 0 && rows.size < total)
      )
        throw new Error("Register changed");
      for (const item of result.items) {
        if (rows.has(item.id)) throw new Error("Register changed");
        rows.set(item.id, item);
      }
      if (rows.size === total) return Array.from(rows.values()).reverse(); // The printed register runs from morning to evening.
      if (rows.size > total) throw new Error("Register changed");
    }
  };
}

export function useGateLogEntry(entryId: string | null) {
  const path = `/gate-log/${encodeURIComponent(entryId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m60.gateLogEntry(s, entryId),
    (c, signal) => c.get(path, GateLogEntrySchema, undefined, { signal }),
    entryId !== null,
  );
}

export function useGateRestrictions(filters: GateRestrictionFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m60.gateRestrictions(s, filters),
    (c, signal) =>
      c.get("/gate-restrictions", GateRestrictionPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useGateRestriction(restrictionId: string | null) {
  const path = `/gate-restrictions/${encodeURIComponent(restrictionId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m60.gateRestriction(s, restrictionId),
    (c, signal) => c.get(path, GateRestrictionSchema, undefined, { signal }),
    restrictionId !== null,
  );
}

// The list and detail keys share the same resource prefix.
const passPrefix = (scope: KeyScope) => queryKeys.m60.visitorPasses(scope, null).slice(0, -2);
const restrictionPrefix = (scope: KeyScope) =>
  queryKeys.m60.gateRestrictions(scope, null).slice(0, -2);

function useOnlineWrite<T, R>(
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const { path, body } = request(vars);
      const result = await client.send("POST", path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

const passAction = (passId: string, action: string) =>
  `/visitor-passes/${encodeURIComponent(passId)}/${action}`;

export function useCreateVisitorPass() {
  return useOnlineWrite(
    (body: VisitorPassCreateInput) => ({ path: "/visitor-passes", body }),
    VisitorPassSchema,
    passPrefix,
  );
}

export function useCheckInVisitor() {
  return useOnlineWrite(
    ({ passId, input }: { passId: string; input: VisitorCheckInInput }) => ({
      path: passAction(passId, "check-in"),
      body: input,
    }),
    VisitorPassSchema,
    passPrefix,
  );
}

export function useCheckOutVisitor() {
  return useOnlineWrite(
    ({ passId }: { passId: string }) => ({ path: passAction(passId, "check-out") }),
    VisitorPassSchema,
    passPrefix,
  );
}

export function useDenyVisitor() {
  return useOnlineWrite(
    ({ passId, input }: { passId: string; input: VisitorDenyInput }) => ({
      path: passAction(passId, "deny"),
      body: input,
    }),
    VisitorPassSchema,
    passPrefix,
  );
}

export function useCancelVisitorPass() {
  return useOnlineWrite(
    ({ passId }: { passId: string }) => ({ path: passAction(passId, "cancel") }),
    VisitorPassSchema,
    passPrefix,
  );
}

export function useCreateGateRestriction() {
  return useOnlineWrite(
    (body: GateRestrictionCreateInput) => ({ path: "/gate-restrictions", body }),
    GateRestrictionSchema,
    restrictionPrefix,
  );
}

export function useEndGateRestriction() {
  return useOnlineWrite(
    ({ restrictionId, input }: { restrictionId: string; input: GateRestrictionEndInput }) => ({
      path: `/gate-restrictions/${encodeURIComponent(restrictionId)}/end`,
      body: input,
    }),
    GateRestrictionSchema,
    restrictionPrefix,
  );
}

export function useRecordGateEntry() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<GateLogEntryInput, GateLogEntry>({
    moduleId: "M60",
    operation: "gate.record",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const entry = await client.send("POST", "/gate-log", body, GateLogEntrySchema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) {
        await qc.invalidateQueries({ queryKey: queryKeys.m60.gateLog(scope, null).slice(0, -2) });
      }
      return entry;
    },
  });
}
