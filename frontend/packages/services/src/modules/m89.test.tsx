import {
  ASSET,
  EQUIPMENT_CALIBRATION,
  LAB_RISK_CHECK,
  LEARNER,
  PRACTICAL_COMPETENCY,
  ROOM,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useEquipmentCalibrations,
  useLabRiskChecks,
  useLabSafetyLogEntries,
  usePracticalCompetencies,
  usePracticalLogEntries,
  usePracticalProgress,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M89 hooks", () => {
  it("loads all M89 hooks and filters for Northbridge admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbRobert });
    const { result } = renderHook(
      () => ({
        logs: useLabSafetyLogEntries(),
        checks: useLabRiskChecks(),
        checksByRoom: useLabRiskChecks(ROOM.nb[1]),
        calibrations: useEquipmentCalibrations(),
        calibrationsByAsset: useEquipmentCalibrations(ASSET.nbCentrifuge),
        competencies: usePracticalCompetencies(),
        practicalLogs: usePracticalLogEntries(),
        practicalLogsByLearner: usePracticalLogEntries(LEARNER.nbJordan),
        progress: usePracticalProgress(),
        progressByLearner: usePracticalProgress(LEARNER.nbSofia),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.logs.data?.total).toBe(5);
        expect(r.checks.data?.total).toBe(1);
        expect(r.checksByRoom.data?.items.map((item) => item.id)).toEqual([
          LAB_RISK_CHECK.nbBlocked,
        ]);
        expect(r.calibrations.data?.total).toBe(2);
        expect(r.calibrationsByAsset.data?.items.map((item) => item.id)).toEqual([
          EQUIPMENT_CALIBRATION.nbCentrifuge,
        ]);
        expect(r.competencies.data?.total).toBe(2);
        expect(r.practicalLogs.data?.total).toBe(5);
        expect(r.practicalLogsByLearner.data?.items).toHaveLength(2);
        expect(r.progress.data?.total).toBe(2);
        expect(r.progressByLearner.data?.items.map((item) => item.competencyId)).toEqual([
          PRACTICAL_COMPETENCY.nbFlight,
        ]);
      },
      { timeout: 5000 },
    );
  });

  it("loads all M89 endpoints for a Northbridge teacher", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbElena });
    const { result } = renderHook(
      () => ({
        logs: useLabSafetyLogEntries(),
        checks: useLabRiskChecks(),
        calibrations: useEquipmentCalibrations(),
        competencies: usePracticalCompetencies(),
        practicalLogs: usePracticalLogEntries(),
        progress: usePracticalProgress(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.logs.data?.total).toBe(5);
        expect(r.checks.data?.total).toBe(1);
        expect(r.calibrations.data?.total).toBe(2);
        expect(r.competencies.data?.total).toBe(2);
        expect(r.practicalLogs.data?.total).toBe(5);
        expect(r.progress.data?.total).toBe(2);
      },
      { timeout: 5000 },
    );
  });
});
