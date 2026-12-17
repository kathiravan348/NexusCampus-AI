import {
  CrisisLogEntrySchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  MusterEntrySchema,
  PAGE_SIZE_MAX,
  ReunificationSchema,
  pageSchema,
  type EmergencyAiDecision,
  type EmergencyMode,
  type EmergencyStatus,
  type MusterPersonKind,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

/** M85 emergency, safety & crisis reads (NEX-516). Write hooks come with the screens (NEX-519). */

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
    (c, signal) => c.get("/muster-entries", MusterPage, { ...all, ...filters }, { signal }),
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
