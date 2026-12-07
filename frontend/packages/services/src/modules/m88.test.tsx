import {
  ARCHIVE_RECORD,
  STATUTORY_RETURN_PACK,
  STATUTORY_RETURN_RUN,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useArchiveRecord,
  useArchiveRecords,
  useArchiveRecordVersions,
  useStatutoryReturnIssues,
  useStatutoryReturnPacks,
  useStatutoryReturnRun,
  useStatutoryReturnRuns,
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
