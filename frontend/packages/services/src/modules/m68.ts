import {
  EmployerReviewSchema,
  InternshipHoursSchema,
  InternshipSchema,
  LogbookEntrySchema,
  LogbookSummarySchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type InternshipKind,
  type InternshipStatus,
  type LogbookEntryStatus,
  type LogbookSummaryDecision,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const InternshipPage = pageSchema(InternshipSchema);
const LogbookEntryPage = pageSchema(LogbookEntrySchema);
const EmployerReviewPage = pageSchema(EmployerReviewSchema);
const LogbookSummaryPage = pageSchema(LogbookSummarySchema);

export interface InternshipFilters {
  readonly status?: InternshipStatus;
  readonly kind?: InternshipKind;
}

export interface InternshipFiltersById {
  readonly internshipId?: string;
}

export interface LogbookEntryFilters extends InternshipFiltersById {
  readonly status?: LogbookEntryStatus;
}

export interface LogbookSummaryFilters extends InternshipFiltersById {
  readonly decision?: LogbookSummaryDecision;
}

export function useInternships(filters: InternshipFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m68.internships(s, filters),
    (c, signal) => c.get("/internships", InternshipPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useInternshipHours(internshipId: string) {
  return useScopedQuery(
    (s) => queryKeys.m68.internshipHours(s, internshipId),
    (c, signal) =>
      c.get(
        `/internships/${encodeURIComponent(internshipId)}/hours`,
        InternshipHoursSchema,
        undefined,
        { signal },
      ),
  );
}

export function useLogbookEntries(filters: LogbookEntryFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m68.logbookEntries(s, filters),
    (c, signal) => c.get("/logbook-entries", LogbookEntryPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useEmployerReviews(filters: InternshipFiltersById & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m68.employerReviews(s, filters),
    (c, signal) =>
      c.get("/employer-reviews", EmployerReviewPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useLogbookSummaries(filters: LogbookSummaryFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m68.logbookSummaries(s, filters),
    (c, signal) =>
      c.get("/logbook-summaries", LogbookSummaryPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}
