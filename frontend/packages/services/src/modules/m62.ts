import {
  BehaviourIncidentSchema,
  BehaviourPointSchema,
  CounsellingSessionSchema,
  PAGE_SIZE_MAX,
  RiskSignalSchema,
  SafeguardingCaseSchema,
  SafeguardingChronologyEntrySchema,
  pageSchema,
  type BehaviourKind,
  type BehaviourSeverity,
  type RiskDecision,
  type RiskSignalLevel,
  type SafeguardingLevel,
  type SafeguardingStatus,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

/**
 * M62 wellbeing, behaviour & safeguarding reads (NEX-552). Special-category data (D192 rule 2): every read is audited
 * by the server. Risk signals are AI suggestions a trained person decides (D199). Write hooks come later (D197).
 */

const all = { pageSize: PAGE_SIZE_MAX };
const PointPage = pageSchema(BehaviourPointSchema);
const IncidentPage = pageSchema(BehaviourIncidentSchema);
const SessionPage = pageSchema(CounsellingSessionSchema);
const CasePage = pageSchema(SafeguardingCaseSchema);
const EntryPage = pageSchema(SafeguardingChronologyEntrySchema);
const SignalPage = pageSchema(RiskSignalSchema);

export interface BehaviourPointFilters {
  readonly learnerId?: string;
  readonly kind?: BehaviourKind;
}

export interface BehaviourIncidentFilters {
  readonly learnerId?: string;
  readonly severity?: BehaviourSeverity;
}

export interface SafeguardingCaseFilters {
  readonly learnerId?: string;
  readonly status?: SafeguardingStatus;
  readonly level?: SafeguardingLevel;
}

export interface RiskSignalFilters {
  readonly decision?: RiskDecision;
  readonly level?: RiskSignalLevel;
}

export function useBehaviourPoints(filters: BehaviourPointFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m62.behaviourPoints(s, filters),
    (c, signal) => c.get("/behaviour-points", PointPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useBehaviourIncidents(filters: BehaviourIncidentFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m62.behaviourIncidents(s, filters),
    (c, signal) => c.get("/behaviour-incidents", IncidentPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useBehaviourIncident(incidentId: string | null) {
  const path = `/behaviour-incidents/${encodeURIComponent(incidentId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m62.behaviourIncident(s, incidentId),
    (c, signal) => c.get(path, BehaviourIncidentSchema, undefined, { signal }),
    incidentId !== null,
  );
}

export function useCounsellingSessions(
  filters: { readonly learnerId?: string } & Partial<PageAsked> = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m62.counsellingSessions(s, filters),
    (c, signal) => c.get("/counselling-sessions", SessionPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useSafeguardingCases(filters: SafeguardingCaseFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m62.safeguardingCases(s, filters),
    (c, signal) => c.get("/safeguarding-cases", CasePage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useSafeguardingCase(caseId: string | null) {
  const path = `/safeguarding-cases/${encodeURIComponent(caseId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m62.safeguardingCase(s, caseId),
    (c, signal) => c.get(path, SafeguardingCaseSchema, undefined, { signal }),
    caseId !== null,
  );
}

export function useSafeguardingChronology(caseId: string | null) {
  const path = `/safeguarding-cases/${encodeURIComponent(caseId ?? "")}/chronology`;
  return useScopedQuery(
    (s) => queryKeys.m62.chronology(s, caseId),
    (c, signal) => c.get(path, EntryPage, all, { signal }),
    caseId !== null,
  );
}

export function useRiskSignals(filters: RiskSignalFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m62.riskSignals(s, filters),
    (c, signal) => c.get("/risk-signals", SignalPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}
