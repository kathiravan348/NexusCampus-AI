import {
  AlumniEventSchema,
  AlumnusSchema,
  AppealDraftSchema,
  CampaignSchema,
  DonationSchema,
  DonorSegmentSchema,
  EndowmentFundSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AlumniEventMode,
  type AlumniEventStatus,
  type AlumnusStatus,
  type AppealDraftDecision,
  type CampaignStatus,
  type DonationMethod,
  type DonorSegmentDecision,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const AlumnusPage = pageSchema(AlumnusSchema);
const AlumniEventPage = pageSchema(AlumniEventSchema);
const EndowmentFundPage = pageSchema(EndowmentFundSchema);
const CampaignPage = pageSchema(CampaignSchema);
const DonationPage = pageSchema(DonationSchema);
const DonorSegmentPage = pageSchema(DonorSegmentSchema);
const AppealDraftPage = pageSchema(AppealDraftSchema);

export interface AlumnusFilters {
  readonly status?: AlumnusStatus;
  readonly graduationYear?: number;
  readonly consentToContact?: boolean;
}

export function useAlumni(filters: AlumnusFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m70.alumni(s, filters),
    (c, signal) => c.get("/alumni", AlumnusPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
    keepWhilePaging(filters),
  );
}

export interface AlumniEventFilters {
  readonly status?: AlumniEventStatus;
  readonly mode?: AlumniEventMode;
}

export function useAlumniEvents(filters: AlumniEventFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m70.alumniEvents(s, filters),
    (c, signal) => c.get("/alumni-events", AlumniEventPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export function useEndowmentFunds() {
  return useScopedQuery(
    (s) => queryKeys.m70.endowmentFunds(s),
    (c, signal) => c.get("/endowment-funds", EndowmentFundPage, all, { signal }),
    true,
    NO_PERSIST,
  );
}

export interface CampaignFilters {
  readonly status?: CampaignStatus;
  readonly fundId?: string;
}

export function useCampaigns(filters: CampaignFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m70.campaigns(s, filters),
    (c, signal) => c.get("/campaigns", CampaignPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export interface DonationFilters {
  readonly campaignId?: string;
  readonly fundId?: string;
  readonly method?: DonationMethod;
}

export function useDonations(filters: DonationFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m70.donations(s, filters),
    (c, signal) => c.get("/donations", DonationPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
    keepWhilePaging(filters),
  );
}

export interface DonorSegmentFilters {
  readonly decision?: DonorSegmentDecision;
}

export function useDonorSegments(filters: DonorSegmentFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m70.donorSegments(s, filters),
    (c, signal) => c.get("/donor-segments", DonorSegmentPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}

export interface AppealDraftFilters {
  readonly campaignId?: string;
  readonly decision?: AppealDraftDecision;
}

export function useAppealDrafts(filters: AppealDraftFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m70.appealDrafts(s, filters),
    (c, signal) => c.get("/appeal-drafts", AppealDraftPage, { ...all, ...filters }, { signal }),
    true,
    NO_PERSIST,
  );
}
