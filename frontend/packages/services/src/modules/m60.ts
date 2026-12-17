import {
  GateLogEntrySchema,
  GateRestrictionSchema,
  PAGE_SIZE_MAX,
  VisitorPassSchema,
  pageSchema,
  type GateSubjectKind,
  type VisitorPassStatus,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

/** M60 visitors & gate reads (NEX-515). Write hooks come with the screens (NEX-518). */

const all = { pageSize: PAGE_SIZE_MAX };
const VisitorPassPage = pageSchema(VisitorPassSchema);
const GateLogPage = pageSchema(GateLogEntrySchema);
const GateRestrictionPage = pageSchema(GateRestrictionSchema);

export interface VisitorPassFilters {
  readonly status?: VisitorPassStatus;
  readonly campusId?: string;
  /** UTC instants over `expectedFrom`. */
  readonly from?: string;
  readonly to?: string;
}

export interface GateLogFilters {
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

export function useVisitorPasses(filters: VisitorPassFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m60.visitorPasses(s, filters),
    (c, signal) => c.get("/visitor-passes", VisitorPassPage, { ...all, ...filters }, { signal }),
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

export function useGateLog(filters: GateLogFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m60.gateLog(s, filters),
    (c, signal) => c.get("/gate-log", GateLogPage, { ...all, ...filters }, { signal }),
  );
}

export function useGateLogEntry(entryId: string | null) {
  const path = `/gate-log/${encodeURIComponent(entryId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m60.gateLogEntry(s, entryId),
    (c, signal) => c.get(path, GateLogEntrySchema, undefined, { signal }),
    entryId !== null,
  );
}

export function useGateRestrictions(filters: GateRestrictionFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m60.gateRestrictions(s, filters),
    (c, signal) =>
      c.get("/gate-restrictions", GateRestrictionPage, { ...all, ...filters }, { signal }),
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
