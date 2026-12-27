import {
  CampusEventSchema,
  ClubMembershipSchema,
  ClubSchema,
  EventPlanDraftSchema,
  EventRegistrationSchema,
  HousePointSchema,
  HouseSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CampusEventKind,
  type CampusEventStatus,
  type EventPlanDecision,
  type RegistrationStatus,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { z } from "zod";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const CampusEventPage = pageSchema(CampusEventSchema);
const ClubPage = pageSchema(ClubSchema);
const ClubMembershipPage = pageSchema(ClubMembershipSchema);
export const EventRegistrationResponseSchema = z
  .strictObject(EventRegistrationSchema.shape)
  .superRefine((row, ctx) => {
    const result = EventRegistrationSchema.safeParse(row);
    if (result.success) return;
    for (const issue of result.error.issues) {
      if (issue.path[0] === "providerReference" && row.providerReference === null) continue;
      ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
    }
  });
const EventRegistrationPage = pageSchema(EventRegistrationResponseSchema);
const HousePage = pageSchema(HouseSchema);
const HousePointPage = pageSchema(HousePointSchema);
const EventPlanDraftPage = pageSchema(EventPlanDraftSchema);

export interface CampusEventFilters {
  readonly kind?: CampusEventKind;
  readonly status?: CampusEventStatus;
  readonly from?: string;
  readonly to?: string;
}

export interface ClubFilters {
  readonly active?: boolean;
}

export interface ClubMembershipFilters {
  readonly clubId?: string;
  readonly learnerId?: string;
}

export interface EventRegistrationFilters {
  readonly eventId?: string;
  readonly status?: RegistrationStatus;
}

export interface HouseFilters {
  readonly active?: boolean;
}

export interface HousePointFilters {
  readonly houseId?: string;
  readonly eventId?: string;
}

export interface EventPlanDraftFilters {
  readonly eventId?: string;
  readonly decision?: EventPlanDecision;
}

export function useCampusEvents(filters: CampusEventFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.campusEvents(s, filters),
    (c, signal) => c.get("/campus-events", CampusEventPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useClubs(filters: ClubFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.clubs(s, filters),
    (c, signal) => c.get("/clubs", ClubPage, { ...all, ...filters }, { signal }),
  );
}

export function useClubMemberships(filters: ClubMembershipFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.clubMemberships(s, filters),
    (c, signal) =>
      c.get("/club-memberships", ClubMembershipPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useEventRegistrations(filters: EventRegistrationFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.eventRegistrations(s, filters),
    (c, signal) =>
      c.get("/event-registrations", EventRegistrationPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useHouses(filters: HouseFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.houses(s, filters),
    (c, signal) => c.get("/houses", HousePage, { ...all, ...filters }, { signal }),
  );
}

export function useHousePoints(filters: HousePointFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.housePoints(s, filters),
    (c, signal) => c.get("/house-points", HousePointPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useEventPlanDrafts(filters: EventPlanDraftFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m64.eventPlanDrafts(s, filters),
    (c, signal) =>
      c.get("/event-plan-drafts", EventPlanDraftPage, { ...all, ...filters }, { signal }),
  );
}
