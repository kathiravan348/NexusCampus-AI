import { ArchiveRecordSchema, StatutoryReturnRunSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ARCHIVE_RECORD as RECORD,
  INSTITUTION,
  PERSON,
  ROLE_PROFILES,
  STATUTORY_RETURN_PACK as PACK,
  STATUTORY_RETURN_RUN as RUN,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const { riverside: rv, northbridge: nb, harmony: hm } = TENANT;
const BASE = "http://localhost/api/v1";
const staffId = (tenantId: string, personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  )!.id;

let seq = 0;
const nextKey = () => `k-m88-${++seq}`;

function post(
  path: string,
  body?: unknown,
  opts: { userId?: string; tenantId?: string; key?: string | null } = {},
) {
  const { userId = USER.rvHelen, tenantId = rv, key = nextKey() } = opts;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenantId,
    [MOCK_HEADER.user]: userId,
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return fetch(`${BASE}${path}`, {
    method: "POST",
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

function keepEffective(packId: string) {
  const pack = mockDb.statutoryReturnPacks.find((p) => p.id === packId);
  if (pack) Object.assign(pack, { effectiveFrom: "2020-01-01", effectiveTo: "2099-12-31" });
}

const runPayload = (overrides: Record<string, unknown> = {}) => ({
  clientId: "11111111-1111-4111-8111-111111111111",
  packId: PACK.gbK12,
  institutionId: INSTITUTION.riversideSchool,
  periodLabel: "Spring 2027",
  ...overrides,
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M88 write handlers", () => {
  it("starts runs with clientId dedupe, checks pack/institution/dups, allows rerun", async () => {
    keepEffective(PACK.gbK12);
    const before = mockDb.statutoryReturnRuns.length;
    const body = runPayload();
    const res1 = await post("/statutory-return-runs", body);
    expect(res1.status).toBe(201);
    const created = StatutoryReturnRunSchema.parse(await res1.json());
    expect(created).toMatchObject({
      status: "draft",
      packId: PACK.gbK12,
      institutionId: INSTITUTION.riversideSchool,
      periodLabel: "Spring 2027",
      preparedByStaffProfileId: staffId(rv, PERSON.rvHelen),
      errorCount: 0,
      warningCount: 0,
      outputFileId: null,
    });
    expect(mockDb.statutoryReturnRuns).toHaveLength(before + 1);

    const res2 = await post("/statutory-return-runs", body);
    expect(res2.status).toBe(200);
    expect(StatutoryReturnRunSchema.parse(await res2.json()).id).toBe(created.id);
    expect(mockDb.statutoryReturnRuns).toHaveLength(before + 1);

    const dup = await post(
      "/statutory-return-runs",
      runPayload({ clientId: "22222222-2222-4222-8222-222222222222" }),
    );
    expect(dup.status).toBe(409);

    const expiredPack = mockDb.statutoryReturnPacks.find((p) => p.id === PACK.gbK12)!;
    expiredPack.effectiveTo = "2020-01-01";
    const expRes = await post(
      "/statutory-return-runs",
      runPayload({ clientId: "33333333-3333-4333-8333-333333333333", periodLabel: "Summer 2027" }),
    );
    expect(expRes.status).toBe(422);
    expect((await expRes.json()).error.details[0]?.path).toBe("packId");

    keepEffective(PACK.usHe);
    const wrongType = await post(
      "/statutory-return-runs",
      runPayload({
        clientId: "44444444-4444-4444-8444-444444444444",
        packId: PACK.usHe,
        periodLabel: "Summer 2027",
      }),
    );
    expect(wrongType.status).toBe(422);
    expect((await wrongType.json()).error.details[0]?.path).toBe("institutionId");

    keepEffective(PACK.gbK12);
    const otherInst = await post(
      "/statutory-return-runs",
      runPayload({
        clientId: "55555555-5555-4555-8555-555555555555",
        institutionId: INSTITUTION.northbridge,
        periodLabel: "Summer 2027",
      }),
    );
    expect(otherInst.status).toBe(422);
    expect((await otherInst.json()).error.details[0]?.path).toBe("institutionId");

    keepEffective(PACK.sgSk);
    const rerun = await post(
      "/statutory-return-runs",
      {
        clientId: "66666666-6666-4666-8666-666666666666",
        packId: PACK.sgSk,
        institutionId: INSTITUTION.harmony,
        periodLabel: "2026 Annual",
      },
      { userId: USER.hmWeiLing, tenantId: hm },
    );
    expect(rerun.status).toBe(201);
  });

  it("validates, submits and records outcomes with replay, guards and no echo", async () => {
    keepEffective(PACK.gbK12);
    const valFixes = await post(`/statutory-return-runs/${RUN.rvAutumnNeedsFixes}/validate`);
    expect(valFixes.status).toBe(200);
    expect(StatutoryReturnRunSchema.parse(await valFixes.json())).toMatchObject({
      status: "needs_fixes",
      errorCount: 2,
      warningCount: 1,
      outputFileId: null,
    });

    const draft = StatutoryReturnRunSchema.parse(
      await (await post("/statutory-return-runs", runPayload())).json(),
    );
    const secretRef = "SecretAuthorityRef-991";
    const subDraft = await post(`/statutory-return-runs/${draft.id}/submit`, {
      authorityReference: secretRef,
    });
    expect(subDraft.status).toBe(409);
    expect(await subDraft.text()).not.toContain(secretRef);

    const valReady = await post(`/statutory-return-runs/${draft.id}/validate`);
    expect(valReady.status).toBe(200);
    const ready = StatutoryReturnRunSchema.parse(await valReady.json());
    expect(ready).toMatchObject({ status: "ready", errorCount: 0, warningCount: 0 });
    expect(ready.outputFileId).toMatch(/^[^:/\\\s]+$/);
    expect((await post(`/statutory-return-runs/${draft.id}/validate`)).status).toBe(409);

    const sub = await post(
      `/statutory-return-runs/${draft.id}/submit`,
      { authorityReference: "DFE-2027-0042" },
      { key: "idemp-submit-1" },
    );
    expect(sub.status).toBe(200);
    const submitted = StatutoryReturnRunSchema.parse(await sub.json());
    expect(submitted).toMatchObject({
      status: "submitted",
      submittedByStaffProfileId: staffId(rv, PERSON.rvHelen),
      authorityReference: "DFE-2027-0042",
    });
    expect(submitted.submittedAt).not.toBeNull();

    const subReplay = await post(
      `/statutory-return-runs/${draft.id}/submit`,
      { authorityReference: "DFE-2027-0042" },
      { key: "idemp-submit-1" },
    );
    expect(subReplay.status).toBe(200);
    expect((await subReplay.json()).submittedAt).toBe(submitted.submittedAt);
    expect(
      (await post(`/statutory-return-runs/${draft.id}/submit`, { authorityReference: null }))
        .status,
    ).toBe(409);

    const secretNote = "ConfidentialRejectionNote-77";
    const noNote = await post(`/statutory-return-runs/${draft.id}/outcome`, {
      outcome: "rejected",
      rejectionNote: null,
    });
    expect(noNote.status).toBe(422);
    expect((await noNote.json()).error.details[0]?.path).toBe("rejectionNote");

    const strayNote = await post(`/statutory-return-runs/${draft.id}/outcome`, {
      outcome: "accepted",
      rejectionNote: secretNote,
    });
    expect(strayNote.status).toBe(422);
    expect(await strayNote.text()).not.toContain(secretNote);

    const out = await post(
      `/statutory-return-runs/${draft.id}/outcome`,
      { outcome: "rejected", rejectionNote: "Enrolment count mismatch on section 3." },
      { key: "idemp-outcome-1" },
    );
    expect(out.status).toBe(200);
    expect(StatutoryReturnRunSchema.parse(await out.json())).toMatchObject({
      status: "rejected",
      rejectionNote: "Enrolment count mismatch on section 3.",
    });

    const outReplay = await post(
      `/statutory-return-runs/${draft.id}/outcome`,
      { outcome: "rejected", rejectionNote: "Enrolment count mismatch on section 3." },
      { key: "idemp-outcome-1" },
    );
    expect(outReplay.status).toBe(200);
    const outTwice = await post(`/statutory-return-runs/${draft.id}/outcome`, {
      outcome: "accepted",
      rejectionNote: null,
    });
    expect(outTwice.status).toBe(409);

    const acc = await post(
      `/statutory-return-runs/${RUN.nbFallSubmitted}/outcome`,
      { outcome: "accepted", rejectionNote: null },
      { userId: USER.nbRobert, tenantId: nb },
    );
    expect(acc.status).toBe(200);
    expect(StatutoryReturnRunSchema.parse(await acc.json())).toMatchObject({
      status: "accepted",
      rejectionNote: null,
    });
  });

  it("sets/lifts legal holds, blocks shredded/duplicates, keeps versions intact", async () => {
    const versionsBefore = structuredClone(mockDb.archiveRecordVersions);
    const noNote = await post(`/archive-records/${RECORD.rvMinutes}/legal-hold`, {
      legalHold: true,
      note: null,
    });
    expect(noNote.status).toBe(422);
    expect((await noNote.json()).error.details[0]?.path).toBe("note");

    const secretHold = "PrivateLegalHoldReason-88";
    const badLift = await post(`/archive-records/${RECORD.rvTranscript}/legal-hold`, {
      legalHold: false,
      note: secretHold,
    });
    expect(badLift.status).toBe(422);
    expect(await badLift.text()).not.toContain(secretHold);

    const setHold = await post(
      `/archive-records/${RECORD.rvMinutes}/legal-hold`,
      { legalHold: true, note: "Statutory audit inquiry." },
      { key: "idemp-hold-1" },
    );
    expect(setHold.status).toBe(200);
    const held = ArchiveRecordSchema.parse(await setHold.json());
    expect(held).toMatchObject({ legalHold: true, legalHoldNote: "Statutory audit inquiry." });

    const holdReplay = await post(
      `/archive-records/${RECORD.rvMinutes}/legal-hold`,
      { legalHold: true, note: "Statutory audit inquiry." },
      { key: "idemp-hold-1" },
    );
    expect(holdReplay.status).toBe(200);
    expect((await holdReplay.json()).updatedAt).toBe(held.updatedAt);

    const sameAgain = await post(`/archive-records/${RECORD.rvMinutes}/legal-hold`, {
      legalHold: true,
      note: secretHold,
    });
    expect(sameAgain.status).toBe(409);
    expect(await sameAgain.text()).not.toContain(secretHold);

    const lift = await post(`/archive-records/${RECORD.rvMinutes}/legal-hold`, {
      legalHold: false,
      note: null,
    });
    expect(lift.status).toBe(200);
    expect(ArchiveRecordSchema.parse(await lift.json())).toMatchObject({
      legalHold: false,
      legalHoldNote: null,
    });
    expect(mockDb.archiveRecordVersions).toEqual(versionsBefore);

    const shredded = await post(
      `/archive-records/${RECORD.hmOtherShredded}/legal-hold`,
      { legalHold: true, note: "Should fail" },
      { userId: USER.hmWeiLing, tenantId: hm },
    );
    expect(shredded.status).toBe(409);
  });

  it("enforces permissions, staff profile, key, cross-tenant 404 and M88 plan", async () => {
    const asTom = { userId: USER.rvTom };
    const submitBody = { authorityReference: null };
    const acceptBody = { outcome: "accepted", rejectionNote: null };
    const holdBody = { legalHold: true, note: "Audit" };
    const forbidden = await Promise.all([
      post("/statutory-return-runs", runPayload(), asTom),
      post(`/statutory-return-runs/${RUN.rvAutumnNeedsFixes}/validate`, undefined, asTom),
      post(`/statutory-return-runs/${RUN.rvAutumnReady}/submit`, submitBody, asTom),
      post(`/statutory-return-runs/${RUN.rvAutumnReady}/outcome`, acceptBody, asTom),
      post(`/archive-records/${RECORD.rvMinutes}/legal-hold`, holdBody, asTom),
    ]);
    for (const res of forbidden) expect(res.status).toBe(403);

    const xTenant = await Promise.all([
      post(`/statutory-return-runs/${RUN.nbFallSubmitted}/validate`),
      post(`/statutory-return-runs/${RUN.nbFallSubmitted}/submit`, submitBody),
      post(`/statutory-return-runs/${RUN.nbFallSubmitted}/outcome`, acceptBody),
      post(`/archive-records/${RECORD.nbCertificate}/legal-hold`, holdBody),
    ]);
    for (const res of xTenant) expect(res.status).toBe(404);

    const noKey = await post("/statutory-return-runs", runPayload(), { key: null });
    expect(noKey.status).toBe(400);

    mockDb.roleProfiles = mockDb.roleProfiles.filter(
      (p) => !(p.tenantId === rv && p.personId === PERSON.rvHelen && p.kind === "staff"),
    );
    expect((await post("/statutory-return-runs", runPayload())).status).toBe(403);
    expect(
      (await post(`/statutory-return-runs/${RUN.rvAutumnReady}/submit`, submitBody)).status,
    ).toBe(403);

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M88"),
    );
    const disabled = await post("/statutory-return-runs", runPayload());
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
    const disabledArch = await post(`/archive-records/${RECORD.rvMinutes}/legal-hold`, holdBody);
    expect(disabledArch.status).toBe(403);
    expect(await disabledArch.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
