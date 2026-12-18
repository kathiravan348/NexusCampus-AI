import { TENANT, USER } from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  useFitnessRecords,
  useMatchContributions,
  useSportFixtures,
  useSportTeams,
  useTrainingAttendance,
  useTrainingSessions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();

describe("M65 hooks", () => {
  it("loads every sports endpoint with supplied filters", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        teams: useSportTeams({ active: true }),
        fixtures: useSportFixtures({ teamId: "sptm-rv-football", status: "played" }),
        contributions: useMatchContributions({ fixtureId: "spfx-rv-oakridge" }),
        sessions: useTrainingSessions({ teamId: "sptm-rv-football" }),
        attendance: useTrainingAttendance({ sessionId: "spts-rv-football" }),
        fitness: useFitnessRecords(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );
    await waitFor(
      () => {
        const hooks = result.current;
        expect(hooks.teams.data?.items.map((row) => row.id)).toEqual([
          "sptm-rv-athletics",
          "sptm-rv-football",
        ]);
        expect(hooks.fixtures.data?.items.map((row) => row.id)).toEqual(["spfx-rv-oakridge"]);
        expect(hooks.contributions.data?.items.map((row) => row.id)).toEqual([
          "spmc-rv-football-goal",
          "spmc-rv-football-assist",
        ]);
        expect(hooks.sessions.data?.items.map((row) => row.id)).toEqual(["spts-rv-football"]);
        expect(hooks.attendance.data?.items.map((row) => row.id)).toEqual([
          "spta-rv-oliver",
          "spta-rv-leo-absent",
          "spta-rv-leo-correction",
        ]);
        expect(hooks.fitness.data?.items.map((row) => row.id)).toEqual(["spfr-rv-shuttle-run"]);
      },
      { timeout: 5000 },
    );
  });
});
