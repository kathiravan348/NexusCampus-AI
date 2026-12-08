import {
  ApiErrorSchema,
  PracticalLogEntrySchema,
  PracticalProgressSchema,
  pageSchema,
  type PracticalLogEntryInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ASSET,
  FACILITY_FILE,
  LEARNER,
  PRACTICAL_COMPETENCY as PC,
  PRACTICAL_LOG as PL,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const NB = TENANT.northbridge;
const ProgressPage = pageSchema(PracticalProgressSchema);

const validInput = (overrides: Partial<PracticalLogEntryInput> = {}): PracticalLogEntryInput => ({
  clientId: "550e8400-e29b-41d4-a716-446655440001",
  competencyId: PC.nbClinical,
  learnerId: LEARNER.nbJordan,
  startedAt: "2026-11-15T10:00:00Z",
  endedAt: "2026-11-15T11:20:00Z",
  assetId: ASSET.nbCentrifuge,
  note: "Completed skills-lab observation.",
  evidenceFileIds: [FACILITY_FILE.nbClinicalCheck],
  ...overrides,
});

function post(
  path: string,
  body: unknown,
  opts: { userId?: string; tenantId?: string; key?: string | null } = {},
) {
  const { userId = USER.nbElena, tenantId = NB, key = globalThis.crypto.randomUUID() } = opts;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    [MOCK_HEADER.tenant]: tenantId,
    [MOCK_HEADER.user]: userId,
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function getProgress(learnerId: string) {
  return fetch(`http://localhost/api/v1/practical-progress?learnerId=${learnerId}`, {
    headers: { [MOCK_HEADER.tenant]: NB, [MOCK_HEADER.user]: USER.nbElena },
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M89 practical sign-off write handlers", () => {
  it("records an entry (201), replays clientId (200) and same key (201) once", async () => {
    const before = mockDb.practicalLogEntries.length;
    const input = validInput();
    const key = "record-key-1";

    const createdRes = await post("/practical-log-entries", input, { key });
    expect(createdRes.status).toBe(201);
    const created = PracticalLogEntrySchema.parse(await createdRes.json());
    expect(created.status).toBe("submitted");
    expect(created.decidedAt).toBeNull();
    expect(created.rejectionNote).toBeNull();
    expect(mockDb.practicalLogEntries).toHaveLength(before + 1);

    const sameKeyRes = await post("/practical-log-entries", input, { key });
    expect(sameKeyRes.status).toBe(201);
    expect(PracticalLogEntrySchema.parse(await sameKeyRes.json()).id).toBe(created.id);
    expect(mockDb.practicalLogEntries).toHaveLength(before + 1);

    const clientReplayRes = await post("/practical-log-entries", input, { key: "different-key" });
    expect(clientReplayRes.status).toBe(200);
    expect(PracticalLogEntrySchema.parse(await clientReplayRes.json())).toEqual(created);
    expect(mockDb.practicalLogEntries).toHaveLength(before + 1);

    const otherRecorderConflict = await post("/practical-log-entries", input, {
      userId: USER.nbMarcus,
    });
    expect(otherRecorderConflict.status).toBe(409);
  });

  it("validates tenant refs, future endedAt, missing key without echoing ids", async () => {
    const missingKey = await post("/practical-log-entries", validInput(), { key: null });
    expect(missingKey.status).toBe(400);

    const unknownLearnerId = "lrn-secret-unknown-999";
    const badLearner = await post(
      "/practical-log-entries",
      validInput({ learnerId: unknownLearnerId }),
    );
    expect(badLearner.status).toBe(422);
    const badLearnerBody = ApiErrorSchema.parse(await badLearner.json());
    expect(badLearnerBody.error.details?.[0]?.path).toBe("learnerId");
    expect(JSON.stringify(badLearnerBody)).not.toContain(unknownLearnerId);

    const crossTenantLearner = await post(
      "/practical-log-entries",
      validInput({ learnerId: LEARNER.rvOliver }),
    );
    expect(crossTenantLearner.status).toBe(422);
    expect(ApiErrorSchema.parse(await crossTenantLearner.json()).error.details?.[0]?.path).toBe(
      "learnerId",
    );

    const badComp = await post(
      "/practical-log-entries",
      validInput({ competencyId: PC.rvTitration }),
    );
    expect(badComp.status).toBe(422);
    expect(ApiErrorSchema.parse(await badComp.json()).error.details?.[0]?.path).toBe(
      "competencyId",
    );

    const badAsset = await post(
      "/practical-log-entries",
      validInput({ assetId: ASSET.rvProjector }),
    );
    expect(badAsset.status).toBe(422);
    expect(ApiErrorSchema.parse(await badAsset.json()).error.details?.[0]?.path).toBe("assetId");

    const futureEnd = await post(
      "/practical-log-entries",
      validInput({ startedAt: "2099-01-01T10:00:00Z", endedAt: "2099-01-01T11:00:00Z" }),
    );
    expect(futureEnd.status).toBe(422);
    expect(ApiErrorSchema.parse(await futureEnd.json()).error.details?.[0]?.path).toBe("endedAt");
  });

  it("signs off, updates progress, replays idempotently, and rounds hours", async () => {
    const key = "signoff-key-1";
    const res = await post(`/practical-log-entries/${PL.nbJordanClinical2}/sign-off`, undefined, {
      userId: USER.nbElena,
      key,
    });
    expect(res.status).toBe(200);
    const signed = PracticalLogEntrySchema.parse(await res.json());
    expect(signed.status).toBe("signed_off");
    expect(signed.decidedAt).not.toBeNull();

    const progress = ProgressPage.parse(await (await getProgress(LEARNER.nbJordan)).json());
    const clinical = progress.items.find((p) => p.competencyId === PC.nbClinical);
    expect(clinical).toMatchObject({ signedOffCount: 2, signedOffHours: 3.5, complete: true });

    const sameKey = await post(
      `/practical-log-entries/${PL.nbJordanClinical2}/sign-off`,
      undefined,
      { userId: USER.nbElena, key },
    );
    expect(sameKey.status).toBe(200);
    expect(PracticalLogEntrySchema.parse(await sameKey.json())).toEqual(signed);

    const secondSignOff = await post(
      `/practical-log-entries/${PL.nbJordanClinical2}/sign-off`,
      undefined,
      { userId: USER.nbElena, key: "signoff-key-2" },
    );
    expect(secondSignOff.status).toBe(200);
    expect(PracticalLogEntrySchema.parse(await secondSignOff.json())).toEqual(signed);

    const newEntry = PracticalLogEntrySchema.parse(
      await (
        await post(
          "/practical-log-entries",
          validInput({
            clientId: "550e8400-e29b-41d4-a716-446655440002",
            competencyId: PC.nbClinical,
            learnerId: LEARNER.nbSofia,
            startedAt: "2026-11-15T10:00:00Z",
            endedAt: "2026-11-15T11:20:00Z",
          }),
          { userId: USER.nbElena },
        )
      ).json(),
    );
    const managerSignOff = await post(`/practical-log-entries/${newEntry.id}/sign-off`, undefined, {
      userId: USER.nbRobert,
    });
    expect(managerSignOff.status).toBe(200);
    const sofiaProgress = ProgressPage.parse(await (await getProgress(LEARNER.nbSofia)).json());
    expect(sofiaProgress.items.find((p) => p.competencyId === PC.nbClinical)).toMatchObject({
      signedOffCount: 1,
      signedOffHours: 1.3,
      complete: false,
    });
  });

  it("rejects submitted entries, requires a note (422) and blocks bad states (409)", async () => {
    const noNote = await post(`/practical-log-entries/${PL.nbJordanClinical2}/reject`, {});
    expect(noNote.status).toBe(422);
    expect(ApiErrorSchema.parse(await noNote.json()).error.details?.[0]?.path).toBe("note");

    const signedReject = await post(`/practical-log-entries/${PL.nbJordanClinical1}/reject`, {
      note: "Cannot reject signed entry",
    });
    expect(signedReject.status).toBe(409);
    expect(ApiErrorSchema.parse(await signedReject.json()).error.code).toBe("conflict");

    const rejectedSignOff = await post(
      `/practical-log-entries/${PL.nbSofiaFlight2}/sign-off`,
      undefined,
      { userId: USER.nbMarcus },
    );
    expect(rejectedSignOff.status).toBe(409);

    const rejectKey = "reject-key-1";
    const ok = await post(
      `/practical-log-entries/${PL.nbJordanClinical2}/reject`,
      { note: "  Checklist step skipped  " },
      { key: rejectKey },
    );
    expect(ok.status).toBe(200);
    const rejected = PracticalLogEntrySchema.parse(await ok.json());
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectionNote).toBe("Checklist step skipped");
    expect(rejected.decidedAt).not.toBeNull();

    const replay = await post(
      `/practical-log-entries/${PL.nbJordanClinical2}/reject`,
      { note: "Different text" },
      { key: rejectKey },
    );
    expect(replay.status).toBe(200);
    expect(PracticalLogEntrySchema.parse(await replay.json())).toEqual(rejected);

    const again = await post(`/practical-log-entries/${PL.nbJordanClinical2}/reject`, {
      note: "Second reject",
    });
    expect(again.status).toBe(409);
  });

  it("enforces supervisor scope (404), cross-tenant 404, permissions and entitlement", async () => {
    for (const [path, body] of [
      [`/practical-log-entries/${PL.nbJordanClinical2}/sign-off`, undefined],
      [`/practical-log-entries/${PL.nbJordanClinical2}/reject`, { note: "Not my entry" }],
    ] as const) {
      expect((await post(path, body, { userId: USER.nbMarcus })).status).toBe(404);
    }

    for (const [path, body] of [
      [`/practical-log-entries/${PL.rvOliver1}/sign-off`, undefined],
      [`/practical-log-entries/${PL.rvOliver1}/reject`, { note: "Cross tenant" }],
      ["/practical-log-entries/plg-does-not-exist/sign-off", undefined],
    ] as const) {
      expect((await post(path, body, { userId: USER.nbRobert })).status).toBe(404);
    }

    for (const userId of [USER.nbPatricia, USER.nbJordan]) {
      for (const [path, body] of [
        ["/practical-log-entries", validInput()],
        [`/practical-log-entries/${PL.nbJordanClinical2}/sign-off`, undefined],
        [`/practical-log-entries/${PL.nbJordanClinical2}/reject`, { note: "No access" }],
      ] as const) {
        expect((await post(path, body, { userId })).status).toBe(403);
      }
    }

    for (const role of mockDb.roles.filter((r) => r.tenantId === NB)) {
      role.permissions = role.permissions.filter(
        (p) => p !== "m89.signoff.record" && p !== "m89.lab.manage",
      );
    }
    const noPerm = await post("/practical-log-entries", validInput(), { userId: USER.nbElena });
    expect(noPerm.status).toBe(403);
    resetMockDb();

    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (p) => !(p.tenantId === NB && p.kind === "staff"),
    );
    const noStaff = await post("/practical-log-entries", validInput(), { userId: USER.nbElena });
    expect(noStaff.status).toBe(403);
    resetMockDb();

    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === NB && e.moduleId === "M89"),
    );
    const disabled = await post("/practical-log-entries", validInput(), { userId: USER.nbRobert });
    expect(disabled.status).toBe(403);
    expect(ApiErrorSchema.parse(await disabled.json()).error.code).toBe("module_disabled");
  });
});
