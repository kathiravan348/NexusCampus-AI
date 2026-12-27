import {
  AllocationSuggestionSchema,
  BedAllocationSchema,
  HostelBlockSchema,
  HostelRoomSchema,
  MessSubscriptionSchema,
  OutPassSchema,
  PAGE_SIZE_MAX,
  RollCallMarkSchema,
  RollCallSchema,
  pageSchema,
  type AllocationDecision,
  type BedAllocation,
  type OutPassStatus,
  type RollCallKind,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const HostelBlockPage = pageSchema(HostelBlockSchema);
const HostelRoomPage = pageSchema(HostelRoomSchema);
const BedAllocationPage = pageSchema(BedAllocationSchema);
const RollCallPage = pageSchema(RollCallSchema);
const RollCallMarkPage = pageSchema(RollCallMarkSchema);
const OutPassPage = pageSchema(OutPassSchema);
const MessSubscriptionPage = pageSchema(MessSubscriptionSchema);
const AllocationSuggestionPage = pageSchema(AllocationSuggestionSchema);

export interface HostelBlockFilters {
  readonly campusId?: string;
  readonly active?: boolean;
}

export interface HostelRoomFilters {
  readonly blockId?: string;
  readonly active?: boolean;
}

export interface BedAllocationFilters {
  readonly roomId?: string;
  readonly learnerId?: string;
  readonly status?: BedAllocation["status"];
}

export interface RollCallFilters {
  readonly blockId?: string;
  readonly kind?: RollCallKind;
  readonly date?: string;
}

export interface OutPassFilters {
  readonly learnerId?: string;
  readonly status?: OutPassStatus;
}

export interface MessSubscriptionFilters {
  readonly blockId?: string;
  readonly learnerId?: string;
}

export interface AllocationSuggestionFilters {
  readonly blockId?: string;
  readonly decision?: AllocationDecision;
}

export function useHostelBlocks(filters: HostelBlockFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.blocks(s, filters),
    (c, signal) => c.get("/hostel-blocks", HostelBlockPage, { ...all, ...filters }, { signal }),
  );
}

export function useHostelRooms(filters: HostelRoomFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.rooms(s, filters),
    (c, signal) => c.get("/hostel-rooms", HostelRoomPage, { ...all, ...filters }, { signal }),
  );
}

export function useBedAllocations(filters: BedAllocationFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.bedAllocations(s, filters),
    (c, signal) => c.get("/bed-allocations", BedAllocationPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useRollCalls(filters: RollCallFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.rollCalls(s, filters),
    (c, signal) => c.get("/roll-calls", RollCallPage, { ...all, ...filters }, { signal }),
  );
}

export function useRollCallMarks(rollCallId: string | null) {
  return useScopedQuery(
    (s) => queryKeys.m53.rollCallMarks(s, rollCallId),
    (c, signal) =>
      c.get(`/roll-calls/${encodeURIComponent(rollCallId ?? "")}/marks`, RollCallMarkPage, all, {
        signal,
      }),
    Boolean(rollCallId),
  );
}

export function useOutPasses(filters: OutPassFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.outPasses(s, filters),
    (c, signal) => c.get("/out-passes", OutPassPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useMessSubscriptions(filters: MessSubscriptionFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.messSubscriptions(s, filters),
    (c, signal) =>
      c.get("/mess-subscriptions", MessSubscriptionPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useAllocationSuggestions(filters: AllocationSuggestionFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m53.allocationSuggestions(s, filters),
    (c, signal) =>
      c.get(
        "/allocation-suggestions",
        AllocationSuggestionPage,
        { ...all, ...filters },
        { signal },
      ),
  );
}
