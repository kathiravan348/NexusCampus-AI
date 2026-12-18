import {
  TrainingAttendanceSchema,
  type TrainingAttendanceInput,
  type TrainingAttendance,
  type SportTeamInput,
  SportTeamSchema,
  type SportTeamPatch,
  type SquadInput,
  type FixtureInput,
  FixtureSchema,
  type FixturePatch,
  type FixtureResultInput,
  type MatchContributionInput,
  MatchContributionSchema,
  type TrainingSessionInput,
  TrainingSessionSchema,
  type FitnessRecordInput,
  FitnessRecordSchema,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: (scope: KeyScope) => QueryKey,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

export function useAddTeam() {
  return useOnlineWrite(
    "POST",
    (body: SportTeamInput) => ({ path: "/sport-teams", body }),
    SportTeamSchema,
    (scope) => queryKeys.m65.sportTeams(scope, null).slice(0, -1),
  );
}

export function useUpdateTeam() {
  return useOnlineWrite(
    "PATCH",
    ({ teamId, input }: { teamId: string; input: SportTeamPatch }) => ({
      path: `/sport-teams/${encodeURIComponent(teamId)}`,
      body: input,
    }),
    SportTeamSchema,
    (scope) => queryKeys.m65.sportTeams(scope, null).slice(0, -1),
  );
}

export function useSetSquad() {
  return useOnlineWrite(
    "POST",
    ({ teamId, input }: { teamId: string; input: SquadInput }) => ({
      path: `/sport-teams/${encodeURIComponent(teamId)}/squad`,
      body: input,
    }),
    SportTeamSchema,
    (scope) => queryKeys.m65.sportTeams(scope, null).slice(0, -1),
  );
}

export function useAddFixture() {
  return useOnlineWrite(
    "POST",
    (body: FixtureInput) => ({ path: "/sport-fixtures", body }),
    FixtureSchema,
    (scope) => queryKeys.m65.sportFixtures(scope, null).slice(0, -1),
  );
}

export function useUpdateFixture() {
  return useOnlineWrite(
    "PATCH",
    ({ fixtureId, input }: { fixtureId: string; input: FixturePatch }) => ({
      path: `/sport-fixtures/${encodeURIComponent(fixtureId)}`,
      body: input,
    }),
    FixtureSchema,
    (scope) => queryKeys.m65.sportFixtures(scope, null).slice(0, -1),
  );
}

export function useRecordResult() {
  return useOnlineWrite(
    "POST",
    ({ fixtureId, input }: { fixtureId: string; input: FixtureResultInput }) => ({
      path: `/sport-fixtures/${encodeURIComponent(fixtureId)}/result`,
      body: input,
    }),
    FixtureSchema,
    (scope) => queryKeys.m65.sportFixtures(scope, null).slice(0, -1),
  );
}

export function useAddContribution() {
  return useOnlineWrite(
    "POST",
    ({ fixtureId, input }: { fixtureId: string; input: MatchContributionInput }) => ({
      path: `/sport-fixtures/${encodeURIComponent(fixtureId)}/contributions`,
      body: input,
    }),
    MatchContributionSchema,
    (scope) => queryKeys.m65.matchContributions(scope, null).slice(0, -1),
  );
}

export function useAddTrainingSession() {
  return useOnlineWrite(
    "POST",
    (body: TrainingSessionInput) => ({ path: "/training-sessions", body }),
    TrainingSessionSchema,
    (scope) => queryKeys.m65.trainingSessions(scope, null).slice(0, -1),
  );
}

export function useAddFitnessRecord() {
  return useOnlineWrite(
    "POST",
    (body: FitnessRecordInput) => ({ path: "/fitness-records", body }),
    FitnessRecordSchema,
    (scope) => queryKeys.m65.fitnessRecords(scope, null).slice(0, -1),
  );
}

export function useRecordTrainingAttendance() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<TrainingAttendanceInput, TrainingAttendance>({
    moduleId: "M65",
    operation: "training.attendance",
    mergeRule: "append-only",
    priority: "high",
    send: async (client, body, key) => {
      const result = await client.send(
        "POST",
        "/training-attendance",
        body,
        TrainingAttendanceSchema,
        {
          headers: idempotencyHeaders(key),
        },
      );
      if (scope)
        await qc.invalidateQueries({
          queryKey: queryKeys.m65.trainingAttendance(scope, null).slice(0, -1),
        });
      return result;
    },
  });
}
