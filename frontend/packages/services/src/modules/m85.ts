import {
  CrisisLogEntrySchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  MusterEntrySchema,
  PAGE_SIZE_MAX,
  ReunificationSchema,
  pageSchema,
  type CrisisLogEntryInput,
  type EmergencyAiDecision,
  type EmergencyAiDecisionInput,
  type EmergencyBroadcastInput,
  type EmergencyFinishInput,
  type EmergencyMode,
  type EmergencyStartInput,
  type EmergencyStatus,
  type MusterEntry,
  type MusterEntryInput,
  type MusterPersonKind,
  type Reunification,
  type ReunificationInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

/** M85 emergency, safety & crisis reads (NEX-516) and online and outbox writes (NEX-568). */

const all = { pageSize: PAGE_SIZE_MAX };
const EventPage = pageSchema(EmergencyEventSchema);
const BroadcastPage = pageSchema(EmergencyBroadcastSchema);
const MusterPage = pageSchema(MusterEntrySchema);
const ReunificationPage = pageSchema(ReunificationSchema);
const CrisisLogPage = pageSchema(CrisisLogEntrySchema);
const AiDraftPage = pageSchema(EmergencyAiDraftSchema);

export interface EmergencyEventFilters {
  readonly status?: EmergencyStatus;
  readonly mode?: EmergencyMode;
  /** UTC instants over `startedAt`. */
  readonly from?: string;
  readonly to?: string;
}

export interface MusterEntryFilters {
  readonly eventId?: string;
  readonly personKind?: MusterPersonKind;
  /** Only the newest mark per person and event. */
  readonly latest?: boolean;
}

export interface ReunificationFilters {
  readonly eventId?: string;
  readonly learnerId?: string;
}

export interface EmergencyAiDraftFilters {
  readonly eventId?: string;
  readonly decision?: EmergencyAiDecision;
}

export function useEmergencyEvents(filters: EmergencyEventFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m85.events(s, filters),
    (c, signal) => c.get("/emergency-events", EventPage, { ...all, ...filters }, { signal }),
  );
}

export function useEmergencyEvent(eventId: string | null) {
  const path = `/emergency-events/${encodeURIComponent(eventId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m85.event(s, eventId),
    (c, signal) => c.get(path, EmergencyEventSchema, undefined, { signal }),
    eventId !== null,
  );
}

export function useEmergencyBroadcasts(eventId: string | null = null) {
  const query = eventId === null ? all : { ...all, eventId };
  return useScopedQuery(
    (s) => queryKeys.m85.broadcasts(s, eventId),
    (c, signal) => c.get("/emergency-broadcasts", BroadcastPage, query, { signal }),
  );
}

export function useMusterEntries(filters: MusterEntryFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m85.musterEntries(s, filters),
    (c, signal) =>
      c.get("/muster-entries", MusterPage, { ...all, ...filters }, { signal, everyRow: true }),
  );
}

export function useReunifications(filters: ReunificationFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m85.reunifications(s, filters),
    (c, signal) => c.get("/reunifications", ReunificationPage, { ...all, ...filters }, { signal }),
  );
}

export function useCrisisLog(eventId: string | null = null) {
  const query = eventId === null ? all : { ...all, eventId };
  return useScopedQuery(
    (s) => queryKeys.m85.crisisLog(s, eventId),
    (c, signal) => c.get("/crisis-log", CrisisLogPage, query, { signal }),
  );
}

export function useEmergencyAiDrafts(filters: EmergencyAiDraftFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m85.aiDrafts(s, filters),
    (c, signal) => c.get("/emergency-ai-drafts", AiDraftPage, { ...all, ...filters }, { signal }),
  );
}

export function useEmergencyAiDraft(draftId: string | null) {
  const path = `/emergency-ai-drafts/${encodeURIComponent(draftId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m85.aiDraft(s, draftId),
    (c, signal) => c.get(path, EmergencyAiDraftSchema, undefined, { signal }),
    draftId !== null,
  );
}

const eventPrefix = (s: KeyScope) => queryKeys.m85.events(s, null).slice(0, -2);
const draftPrefix = (s: KeyScope) => queryKeys.m85.aiDrafts(s, null).slice(0, -2);
const broadcastPrefix = (s: KeyScope) => queryKeys.m85.broadcasts(s, null).slice(0, -1);
const logPrefix = (s: KeyScope) => queryKeys.m85.crisisLog(s, null).slice(0, -1);
const musterPrefix = (s: KeyScope) => queryKeys.m85.musterEntries(s, null).slice(0, -1);
const releasePrefix = (s: KeyScope) => queryKeys.m85.reunifications(s, null).slice(0, -1);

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

export function useStartEmergency() {
  return useRollWrite(
    "event.start",
    (body: EmergencyStartInput) => ({ path: "/emergency-events", body }),
    EmergencyEventSchema,
    eventPrefix,
  );
}

function useFinishEmergency(action: "end" | "cancel") {
  return useRollWrite(
    action === "end" ? "event.end" : "event.cancel",
    ({ eventId, ...body }: EmergencyFinishInput & { eventId: string }) => ({
      path: `/emergency-events/${encodeURIComponent(eventId)}/${action}`,
      body,
    }),
    EmergencyEventSchema,
    eventPrefix,
  );
}

export function useEndEmergency() {
  return useFinishEmergency("end");
}

export function useCancelEmergency() {
  return useFinishEmergency("cancel");
}

export function useSendBroadcast() {
  return useOnlineWrite(
    (body: EmergencyBroadcastInput) => ({ path: "/emergency-broadcasts", body }),
    EmergencyBroadcastSchema,
    broadcastPrefix,
  );
}

export function useAddCrisisLogEntry() {
  return useOnlineWrite(
    (body: CrisisLogEntryInput) => ({ path: "/crisis-log", body }),
    CrisisLogEntrySchema,
    logPrefix,
  );
}

export function useDecideEmergencyAiDraft() {
  return useOnlineWrite(
    ({ draftId, input }: { draftId: string; input: EmergencyAiDecisionInput }) => ({
      path: `/emergency-ai-drafts/${encodeURIComponent(draftId)}/decide`,
      body: input,
    }),
    EmergencyAiDraftSchema,
    draftPrefix,
  );
}

function useRollWrite<T, R>(
  operation:
    "muster.record" | "reunification.record" | "event.start" | "event.end" | "event.cancel",
  request: (vars: T) => { path: string; body: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
) {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<T, R>({
    moduleId: "M85",
    operation,
    mergeRule: "append-only",
    priority: "high",
    send: async (client, vars, key) => {
      const { path, body } = request(vars);
      const result = await client.send("POST", path, body, schema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

export function useRecordMusterEntry() {
  return useRollWrite<MusterEntryInput, MusterEntry>(
    "muster.record",
    (body) => ({ path: "/muster-entries", body }),
    MusterEntrySchema,
    musterPrefix,
  );
}

export function useRecordReunification() {
  return useRollWrite<ReunificationInput, Reunification>(
    "reunification.record",
    (body) => ({ path: "/reunifications", body }),
    ReunificationSchema,
    releasePrefix,
  );
}
