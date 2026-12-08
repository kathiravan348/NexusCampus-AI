import {
  ASSET,
  EQUIPMENT_CALIBRATION,
  FACILITY_FILE,
  LAB_RISK_CHECK,
  LEARNER,
  PRACTICAL_COMPETENCY,
  PRACTICAL_LOG,
  ROOM,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useEquipmentCalibrations,
  useLabRiskChecks,
  useLabSafetyLogEntries,
  usePracticalCompetencies,
  usePracticalLogEntries,
  usePracticalProgress,
  useRecordPracticalEntry,
  useRejectPracticalEntry,
  useSignOffPracticalEntry,
} from "../index";
import { ADMIN, freshDb, server, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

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

  it("records and signs off practical entries online and refreshes queries", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbElena });
    const { result } = renderHook(
      () => ({
        logs: usePracticalLogEntries(LEARNER.nbJordan),
        progress: usePracticalProgress(LEARNER.nbJordan),
        record: useRecordPracticalEntry(),
        signOff: useSignOffPracticalEntry(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => expect(result.current.logs.data?.items).toHaveLength(2), { timeout: 5000 });

    const recorded = await result.current.record.mutateAsync({
      clientId: "550e8400-e29b-41d4-a716-446655440010",
      competencyId: PRACTICAL_COMPETENCY.nbClinical,
      learnerId: LEARNER.nbJordan,
      startedAt: "2026-11-16T09:00:00Z",
      endedAt: "2026-11-16T10:30:00Z",
      assetId: ASSET.nbCentrifuge,
      note: "Bench observation completed.",
      evidenceFileIds: [FACILITY_FILE.nbClinicalCheck],
    });
    expect(recorded.queued).toBe(false);
    if (!recorded.queued) expect(recorded.data.status).toBe("submitted");

    await waitFor(() => expect(result.current.logs.data?.items).toHaveLength(3), { timeout: 5000 });

    const signed = await result.current.signOff.mutateAsync({
      entryId: PRACTICAL_LOG.nbJordanClinical2,
    });
    expect(signed.queued).toBe(false);
    if (!signed.queued) expect(signed.data.status).toBe("signed_off");

    await waitFor(
      () => {
        const clinical = result.current.progress.data?.items.find(
          (p) => p.competencyId === PRACTICAL_COMPETENCY.nbClinical,
        );
        expect(clinical).toMatchObject({ signedOffCount: 2, signedOffHours: 3.5, complete: true });
      },
      { timeout: 5000 },
    );
  });

  it("queues useSignOffPracticalEntry offline and sends it once on reconnect", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbElena });
    const db = freshDb();
    let online = false;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    let signOffPosts = 0;
    const onReq = ({ request }: { request: Request }) => {
      if (request.method === "POST" && request.url.endsWith("/sign-off")) signOffPosts += 1;
    };
    server.events.on("request:start", onReq);

    try {
      const { result } = renderHook(() => useSignOffPracticalEntry(), {
        wrapper: wrapper({ db }),
      });

      const queued = await result.current.mutateAsync({ entryId: PRACTICAL_LOG.nbJordanClinical2 });
      expect(queued.queued).toBe(true);
      expect(signOffPosts).toBe(0);
      expect(await db.outbox.toArray()).toHaveLength(1);
      expect(
        mockDb.practicalLogEntries.find((e) => e.id === PRACTICAL_LOG.nbJordanClinical2)?.status,
      ).toBe("submitted");

      online = true;
      window.dispatchEvent(new Event("online"));

      await waitFor(
        async () => {
          expect(await db.outbox.toArray()).toHaveLength(0);
          expect(
            mockDb.practicalLogEntries.find((e) => e.id === PRACTICAL_LOG.nbJordanClinical2)
              ?.status,
          ).toBe("signed_off");
        },
        { timeout: 5000 },
      );
      expect(signOffPosts).toBe(1);
    } finally {
      server.events.removeListener("request:start", onReq);
    }
  });

  it("rejects online and fails offline with Connect to save without sending", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.northbridge, userId: USER.nbElena });
    let online = true;
    vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
    let rejectPosts = 0;
    const onReq = ({ request }: { request: Request }) => {
      if (request.method === "POST" && request.url.endsWith("/reject")) rejectPosts += 1;
    };
    server.events.on("request:start", onReq);

    try {
      const { result } = renderHook(
        () => ({
          logs: usePracticalLogEntries(LEARNER.nbJordan),
          reject: useRejectPracticalEntry(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );

      await waitFor(() => expect(result.current.logs.data?.items).toHaveLength(2), {
        timeout: 5000,
      });

      online = false;
      await expect(
        result.current.reject.mutateAsync({
          entryId: PRACTICAL_LOG.nbJordanClinical2,
          input: { note: "Missing step" },
        }),
      ).rejects.toThrow("Connect to save");
      expect(rejectPosts).toBe(0);
      expect(
        mockDb.practicalLogEntries.find((e) => e.id === PRACTICAL_LOG.nbJordanClinical2)?.status,
      ).toBe("submitted");

      online = true;
      const rejected = await result.current.reject.mutateAsync({
        entryId: PRACTICAL_LOG.nbJordanClinical2,
        input: { note: "Missing step" },
      });
      expect(rejected.status).toBe("rejected");
      expect(rejected.rejectionNote).toBe("Missing step");
      expect(rejectPosts).toBe(1);

      await waitFor(
        () => {
          expect(
            result.current.logs.data?.items.find((e) => e.id === PRACTICAL_LOG.nbJordanClinical2)
              ?.status,
          ).toBe("rejected");
        },
        { timeout: 5000 },
      );
    } finally {
      server.events.removeListener("request:start", onReq);
    }
  });
});
