import {
  FitnessRecordSchema,
  FixtureSchema,
  MatchContributionSchema,
  PAGE_SIZE_MAX,
  SportTeamSchema,
  TrainingAttendanceSchema,
  TrainingSessionSchema,
  pageSchema,
  type FixtureStatus,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const SportTeamPage = pageSchema(SportTeamSchema);
const FixturePage = pageSchema(FixtureSchema);
const MatchContributionPage = pageSchema(MatchContributionSchema);
const TrainingSessionPage = pageSchema(TrainingSessionSchema);
const TrainingAttendancePage = pageSchema(TrainingAttendanceSchema);
const FitnessRecordPage = pageSchema(FitnessRecordSchema);

export interface SportTeamFilters {
  readonly active?: boolean;
}

export interface TrainingSessionFilters {
  readonly teamId?: string;
  readonly from?: string;
  readonly to?: string;
}

export interface SportFixtureFilters extends TrainingSessionFilters {
  readonly status?: FixtureStatus;
}

export interface MatchContributionFilters {
  readonly fixtureId?: string;
}

export interface TrainingAttendanceFilters {
  readonly sessionId: string;
}

export interface FitnessRecordFilters {
  readonly learnerId?: string;
}

export function useSportTeams(filters: SportTeamFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m65.sportTeams(s, filters),
    (c, signal) => c.get("/sport-teams", SportTeamPage, { ...all, ...filters }, { signal }),
  );
}

export function useSportFixtures(filters: SportFixtureFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m65.sportFixtures(s, filters),
    (c, signal) => c.get("/sport-fixtures", FixturePage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useMatchContributions(filters: MatchContributionFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m65.matchContributions(s, filters),
    (c, signal) =>
      c.get("/match-contributions", MatchContributionPage, { ...all, ...filters }, { signal }),
  );
}

export function useTrainingSessions(filters: TrainingSessionFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m65.trainingSessions(s, filters),
    (c, signal) =>
      c.get("/training-sessions", TrainingSessionPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useTrainingAttendance(filters: TrainingAttendanceFilters) {
  return useScopedQuery(
    (s) => queryKeys.m65.trainingAttendance(s, filters),
    (c, signal) =>
      c.get("/training-attendance", TrainingAttendancePage, { ...all, ...filters }, { signal }),
  );
}

export function useFitnessRecords(filters: FitnessRecordFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m65.fitnessRecords(s, filters),
    (c, signal) => c.get("/fitness-records", FitnessRecordPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}
