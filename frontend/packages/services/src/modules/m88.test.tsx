import {
  ARCHIVE_RECORD,
  INSTITUTION,
  STATUTORY_RETURN_PACK,
  STATUTORY_RETURN_RUN,
  TENANT,
  USER,
  mockDb,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useArchiveRecord,
  useArchiveRecords,
  useArchiveRecordVersions,
  useRecordStatutoryReturnOutcome,
  useSetArchiveLegalHold,
  useStartStatutoryReturnRun,
  useStatutoryReturnIssues,
  useStatutoryReturnPacks,
  useStatutoryReturnRun,
  useStatutoryReturnRuns,
  useSubmitStatutoryReturnRun,
  useValidateStatutoryReturnRun,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M88 hooks", () => {
  it("loads all M88 hooks and filters for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        packs: useStatutoryReturnPacks(),
        runs: useStatutoryReturnRuns(),
        runsByPack: useStatutoryReturnRuns(STATUTORY_RETURN_PACK.gbK12),
        runsByOtherPack: useStatutoryReturnRuns(STATUTORY_RETURN_PACK.usHe),
        run: useStatutoryReturnRun(STATUTORY_RETURN_RUN.rvAutumnNeedsFixes),
        noRun: useStatutoryReturnRun(null),
        issues: useStatutoryReturnIssues(),
        issuesByRun: useStatutoryReturnIssues(STATUTORY_RETURN_RUN.rvAutumnNeedsFixes),
        records: useArchiveRecords(),
        record: useArchiveRecord(ARCHIVE_RECORD.rvTranscript),
        noRecord: useArchiveRecord(null),
        versions: useArchiveRecordVersions(),
        versionsByRecord: useArchiveRecordVersions(ARCHIVE_RECORD.rvTranscript),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.packs.data?.total).toBe(5);
        expect(r.runs.data?.total).toBe(2);
        expect(r.runsByPack.data?.items).toHaveLength(2);
        expect(r.runsByOtherPack.data?.items).toHaveLength(0);
        expect(r.run.data?.id).toBe(STATUTORY_RETURN_RUN.rvAutumnNeedsFixes);
        expect(r.noRun.fetchStatus).toBe("idle");
        expect(r.issues.data?.total).toBe(4);
        expect(r.issuesByRun.data?.items).toHaveLength(3);
        expect(r.records.data?.total).toBe(2);
        expect(r.record.data?.id).toBe(ARCHIVE_RECORD.rvTranscript);
        expect(r.noRecord.fetchStatus).toBe("idle");
        expect(r.versions.data?.total).toBe(4);
        expect(r.versionsByRecord.data?.items).toHaveLength(3);
      },
      { timeout: 5000 },
    );
  });
});

const T = { timeout: 5000 };

describe("M88 write hooks", () => {
  it("fails every write hook offline and leaves the outbox empty", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    const { result, unmount } = renderHook(
      () => ({
        runs: useStatutoryReturnRuns(),
        start: useStartStatutoryReturnRun(),
        validate: useValidateStatutoryReturnRun(),
        submit: useSubmitStatutoryReturnRun(),
        outcome: useRecordStatutoryReturnOutcome(),
        legalHold: useSetArchiveLegalHold(),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.runs.data?.total).toBe(2), T);

    const reachable = vi.spyOn(window.navigator, "onLine", "get");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const posts = () =>
      fetchSpy.mock.calls.filter(
        ([req, init]) => (init?.method ?? (req instanceof Request ? req.method : null)) === "POST",
      );
    try {
      reachable.mockReturnValue(false);
      await act(async () => {
        await expect(
          result.current.start.mutateAsync({
            clientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            packId: STATUTORY_RETURN_PACK.gbK12,
            institutionId: INSTITUTION.riversideSchool,
            periodLabel: "Spring 2027",
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.validate.mutateAsync({ runId: STATUTORY_RETURN_RUN.rvAutumnNeedsFixes }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.submit.mutateAsync({
            runId: STATUTORY_RETURN_RUN.rvAutumnReady,
            input: { authorityReference: "REF-1" },
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.outcome.mutateAsync({
            runId: STATUTORY_RETURN_RUN.rvAutumnReady,
            input: { outcome: "accepted", rejectionNote: null },
          }),
        ).rejects.toThrow("Connect to save");
        await expect(
          result.current.legalHold.mutateAsync({
            recordId: ARCHIVE_RECORD.rvMinutes,
            input: { legalHold: true, note: "Audit hold" },
          }),
        ).rejects.toThrow("Connect to save");
      });
      await waitFor(() => expect(result.current.legalHold.isError).toBe(true), T);
      expect(posts()).toHaveLength(0);
      expect(await db.outbox.count()).toBe(0);
      unmount();
    } finally {
      fetchSpy.mockRestore();
      reachable.mockRestore();
    }
  });

  it("starts, validates, submits, records outcome and updates run and archive caches", async () => {
    const pack = mockDb.statutoryReturnPacks.find((p) => p.id === STATUTORY_RETURN_PACK.gbK12);
    if (pack) {
      pack.effectiveFrom = "2020-01-01";
      pack.effectiveTo = "2099-12-31";
    }
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const db = freshDb();
    let createdId: string | null = null;
    const { result, rerender } = renderHook(
      ({ runId }: { runId: string | null }) => ({
        runs: useStatutoryReturnRuns(),
        detail: useStatutoryReturnRun(runId),
        issues: useStatutoryReturnIssues(runId),
        records: useArchiveRecords(),
        record: useArchiveRecord(ARCHIVE_RECORD.rvMinutes),
        start: useStartStatutoryReturnRun(),
        validate: useValidateStatutoryReturnRun(),
        submit: useSubmitStatutoryReturnRun(),
        outcome: useRecordStatutoryReturnOutcome(),
        legalHold: useSetArchiveLegalHold(),
      }),
      { initialProps: { runId: createdId }, wrapper: wrapper({ db }) },
    );
    await waitFor(() => {
      expect(result.current.runs.data?.total).toBe(2);
      expect(result.current.record.data?.legalHold).toBe(false);
    }, T);

    await act(async () => {
      const draft = await result.current.start.mutateAsync({
        clientId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        packId: STATUTORY_RETURN_PACK.gbK12,
        institutionId: INSTITUTION.riversideSchool,
        periodLabel: "Spring 2027",
      });
      createdId = draft.id;
    });
    rerender({ runId: createdId });
    await waitFor(() => {
      expect(result.current.runs.data?.total).toBe(3);
      expect(result.current.detail.data?.status).toBe("draft");
    }, T);

    await act(async () => {
      await result.current.validate.mutateAsync({ runId: createdId! });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("ready");
      expect(result.current.detail.data?.outputFileId).not.toBeNull();
    }, T);

    await act(async () => {
      await result.current.submit.mutateAsync({
        runId: createdId!,
        input: { authorityReference: "DFE-2027-0199" },
      });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("submitted");
      expect(result.current.detail.data?.authorityReference).toBe("DFE-2027-0199");
    }, T);

    await act(async () => {
      await result.current.outcome.mutateAsync({
        runId: createdId!,
        input: { outcome: "accepted", rejectionNote: null },
      });
    });
    await waitFor(() => {
      expect(result.current.detail.data?.status).toBe("accepted");
      expect(result.current.runs.data?.items).toContainEqual(
        expect.objectContaining({ id: createdId, status: "accepted" }),
      );
    }, T);

    await act(async () => {
      await result.current.legalHold.mutateAsync({
        recordId: ARCHIVE_RECORD.rvMinutes,
        input: { legalHold: true, note: "Governance review." },
      });
    });
    await waitFor(() => {
      expect(result.current.record.data?.legalHold).toBe(true);
      expect(result.current.record.data?.legalHoldNote).toBe("Governance review.");
      expect(result.current.records.data?.items).toContainEqual(
        expect.objectContaining({ id: ARCHIVE_RECORD.rvMinutes, legalHold: true }),
      );
    }, T);
    expect(await db.outbox.count()).toBe(0);
  });
});
