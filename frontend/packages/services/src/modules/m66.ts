import {
  PAGE_SIZE_MAX,
  RiskAssessmentSchema,
  TripAiDraftSchema,
  TripConsentSchema,
  TripPaymentSchema,
  TripRefundSchema,
  TripRollCallSchema,
  TripSchema,
  TripVersionSchema,
  pageSchema,
  type TripAiDecision,
  type TripStatus,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const TripPage = pageSchema(TripSchema);
const TripVersionPage = pageSchema(TripVersionSchema);
const RiskAssessmentPage = pageSchema(RiskAssessmentSchema);
const TripConsentPage = pageSchema(TripConsentSchema);
const TripPaymentPage = pageSchema(TripPaymentSchema);
const TripRefundPage = pageSchema(TripRefundSchema);
const TripRollCallPage = pageSchema(TripRollCallSchema);
const TripAiDraftPage = pageSchema(TripAiDraftSchema);

export interface TripFilters {
  readonly status?: TripStatus;
}

export interface TripFiltersById {
  readonly tripId?: string;
}

export interface RequiredTripFilters {
  readonly tripId: string;
}

export interface TripConsentFilters extends TripFiltersById {
  readonly learnerId?: string;
}

export interface TripAiDraftFilters extends TripFiltersById {
  readonly decision?: TripAiDecision;
}

export function useTrips(filters: TripFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m66.trips(s, filters),
    (c, signal) => c.get("/trips", TripPage, { ...all, ...filters }, { signal }),
  );
}

export function useTripVersions(filters: RequiredTripFilters) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripVersions(s, filters),
    (c, signal) => c.get("/trip-versions", TripVersionPage, { ...all, ...filters }, { signal }),
  );
}

export function useRiskAssessments(filters: RequiredTripFilters) {
  return useScopedQuery(
    (s) => queryKeys.m66.riskAssessments(s, filters),
    (c, signal) =>
      c.get("/risk-assessments", RiskAssessmentPage, { ...all, ...filters }, { signal }),
  );
}

export function useTripConsents(filters: TripConsentFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripConsents(s, filters),
    (c, signal) => c.get("/trip-consents", TripConsentPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useTripPayments(filters: TripFiltersById & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripPayments(s, filters),
    (c, signal) => c.get("/trip-payments", TripPaymentPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useTripRefunds(filters: TripFiltersById = {}) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripRefunds(s, filters),
    (c, signal) => c.get("/trip-refunds", TripRefundPage, { ...all, ...filters }, { signal }),
  );
}

export function useTripRollCalls(filters: RequiredTripFilters) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripRollCalls(s, filters),
    (c, signal) => c.get("/trip-roll-calls", TripRollCallPage, { ...all, ...filters }, { signal }),
  );
}

export function useTripAiDrafts(filters: TripAiDraftFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m66.tripAiDrafts(s, filters),
    (c, signal) => c.get("/trip-ai-drafts", TripAiDraftPage, { ...all, ...filters }, { signal }),
  );
}
export * from "./m66-files";
export * from "./m66-medical";
