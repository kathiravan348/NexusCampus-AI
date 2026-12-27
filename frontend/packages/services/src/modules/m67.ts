import {
  PAGE_SIZE_MAX,
  RecruiterSchema,
  PlacementDriveSchema,
  PlacementApplicationSchema,
  PlacementOfferSchema,
  GuidanceSessionSchema,
  ResumeReviewSchema,
  JobMatchSchema,
  pageSchema,
  type RecruiterStatus,
  type PlacementDriveStatus,
  type PlacementApplicationStatus,
  type PlacementOfferStatus,
  type JobMatchDecision,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const RecruiterPage = pageSchema(RecruiterSchema);
const PlacementDrivePage = pageSchema(PlacementDriveSchema);
const PlacementApplicationPage = pageSchema(PlacementApplicationSchema);
const PlacementOfferPage = pageSchema(PlacementOfferSchema);
const GuidanceSessionPage = pageSchema(GuidanceSessionSchema);
const ResumeReviewPage = pageSchema(ResumeReviewSchema);
const JobMatchPage = pageSchema(JobMatchSchema);

export interface RecruiterFilters {
  readonly status?: RecruiterStatus;
}

export function useRecruiters(filters: RecruiterFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m67.recruiters(s, filters),
    (c, signal) => c.get("/recruiters", RecruiterPage, { ...all, ...filters }, { signal }),
  );
}

export interface PlacementDriveFilters {
  readonly recruiterId?: string;
  readonly status?: PlacementDriveStatus;
}

export function usePlacementDrives(filters: PlacementDriveFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m67.placementDrives(s, filters),
    (c, signal) =>
      c.get("/placement-drives", PlacementDrivePage, { ...all, ...filters }, { signal }),
  );
}

export interface PlacementApplicationFilters {
  readonly driveId?: string;
  readonly status?: PlacementApplicationStatus;
}

export function usePlacementApplications(
  filters: PlacementApplicationFilters & Partial<PageAsked> = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m67.placementApplications(s, filters),
    (c, signal) =>
      c.get(
        "/placement-applications",
        PlacementApplicationPage,
        { ...all, ...filters },
        { signal },
      ),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export interface PlacementOfferFilters {
  readonly applicationId?: string;
  readonly status?: PlacementOfferStatus;
}

export function usePlacementOffers(filters: PlacementOfferFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m67.placementOffers(s, filters),
    (c, signal) =>
      c.get("/placement-offers", PlacementOfferPage, { ...all, ...filters }, { signal }),
  );
}

export interface GuidanceSessionFilters {
  readonly learnerId?: string;
}

export function useGuidanceSessions(filters: GuidanceSessionFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m67.guidanceSessions(s, filters),
    (c, signal) =>
      c.get("/guidance-sessions", GuidanceSessionPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export interface ResumeReviewFilters {
  readonly applicationId?: string;
}

export function useResumeReviews(filters: ResumeReviewFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m67.resumeReviews(s, filters),
    (c, signal) => c.get("/resume-reviews", ResumeReviewPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export interface JobMatchFilters {
  readonly driveId?: string;
  readonly decision?: JobMatchDecision;
}

export function useJobMatches(filters: JobMatchFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m67.jobMatches(s, filters),
    (c, signal) => c.get("/job-matches", JobMatchPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export * from "./m67-files";
