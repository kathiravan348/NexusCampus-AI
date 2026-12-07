import { ApplicantSchema, CvScreeningSuggestionSchema, OfferSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  APPLICANT as A,
  CV_SCREENING_SUGGESTION as S,
  OFFER as O,
  PERSON,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const asNorthbridge = { user: USER.nbRobert, tenant: TENANT.northbridge };

function send(
  path: string,
  body?: unknown,
  options: { user?: string; tenant?: string; key?: string | null } = {},
) {
  const { user = USER.rvHelen, tenant = rv, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

const stageBody = (stage: string, rejectionReason: string | null = null) => ({
  stage,
  rejectionReason,
});
const applicant = (id: string) => mockDb.applicants.find((row) => row.id === id)!;
const suggestion = (id: string) => mockDb.cvScreeningSuggestions.find((row) => row.id === id)!;
const offer = (id: string) => mockDb.offers.find((row) => row.id === id)!;
const helenStaffId = () =>
  mockDb.roleProfiles.find(
    (row) => row.tenantId === rv && row.personId === PERSON.rvHelen && row.kind === "staff",
  )!.id;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M47 recruitment writes — applicant stage", () => {
  it("moves one step, rejects with reason, withdraws and requires accepted offer", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    const key = globalThis.crypto.randomUUID();
    const first = await send(`/applicants/${A.rvClaire}/stage`, stageBody("screening"), { key });
    expect(first.status).toBe(200);
    const moved = ApplicantSchema.parse(await first.json());
    expect(moved).toMatchObject({
      id: A.rvClaire,
      stage: "screening",
      rejectionReason: null,
      updatedAt: "2026-12-08T10:00:00.000Z",
    });

    vi.setSystemTime(new Date("2026-12-08T10:05:00Z"));
    const replay = await send(`/applicants/${A.rvClaire}/stage`, stageBody("interview"), { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(moved);
    expect(applicant(A.rvClaire).stage).toBe("screening");

    expect((await send(`/applicants/${A.rvClaire}/stage`, stageBody("interview"))).status).toBe(
      200,
    );
    expect((await send(`/applicants/${A.rvClaire}/stage`, stageBody("offer"))).status).toBe(200);

    const secret = "claire@private.example";
    expect((await send(`/applicants/${A.rvSamir}/stage`, stageBody("rejected"))).status).toBe(422);
    const badExtra = await send(`/applicants/${A.rvSamir}/stage`, {
      ...stageBody("rejected", "not_qualified"),
      email: secret,
    });
    expect(badExtra.status).toBe(422);
    expect(await badExtra.text()).not.toContain(secret);
    const rejected = await send(
      `/applicants/${A.rvSamir}/stage`,
      stageBody("rejected", "not_qualified"),
    );
    expect(rejected.status).toBe(200);
    expect(ApplicantSchema.parse(await rejected.json())).toMatchObject({
      stage: "rejected",
      rejectionReason: "not_qualified",
    });
    const withdrawn = await send(`/applicants/${A.rvHannah}/stage`, stageBody("withdrawn"));
    expect(withdrawn.status).toBe(200);
    expect(ApplicantSchema.parse(await withdrawn.json()).stage).toBe("withdrawn");
    expect((await send(`/applicants/${A.rvDavid}/stage`, stageBody("hired"))).status).toBe(409);
    expect((await send(`/offers/${O.rvDavidSent}/response`, { status: "accepted" })).status).toBe(
      200,
    );
    const hired = await send(`/applicants/${A.rvDavid}/stage`, stageBody("hired"));
    expect(hired.status).toBe(200);
    expect(ApplicantSchema.parse(await hired.json()).stage).toBe("hired");
  });

  it("blocks skipping a step, moving backwards, or leaving a final stage (409)", async () => {
    expect((await send(`/applicants/${A.rvClaire}/stage`, stageBody("interview"))).status).toBe(
      409,
    );
    expect((await send(`/applicants/${A.rvHannah}/stage`, stageBody("screening"))).status).toBe(
      409,
    );
    for (const id of [A.nbMaya, A.nbOwen, A.nbNadia]) {
      const res = await send(`/applicants/${id}/stage`, stageBody("withdrawn"), asNorthbridge);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({ error: { code: "conflict" } });
    }
  });
});

describe("M47 recruitment writes — CV screening decisions (A-4)", () => {
  it("records decider and time without changing applicant stage, and blocks re-deciding", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T11:30:00Z"));
    const stageBefore = applicant(A.rvSamir).stage;
    const key = globalThis.crypto.randomUUID();
    const res = await send(
      `/cv-screening-suggestions/${S.rvSamir}/decision`,
      { decision: "overridden" },
      { key },
    );
    expect(res.status).toBe(200);
    const decided = CvScreeningSuggestionSchema.parse(await res.json());
    expect(decided).toMatchObject({
      id: S.rvSamir,
      decision: "overridden",
      decidedByStaffProfileId: helenStaffId(),
      decidedAt: "2026-12-08T11:30:00.000Z",
    });
    expect(applicant(A.rvSamir).stage).toBe(stageBefore);

    const replay = await send(
      `/cv-screening-suggestions/${S.rvSamir}/decision`,
      { decision: "accepted" },
      { key },
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(decided);
    for (const [id, decision, status] of [
      [S.rvSamir, "accepted", 409],
      [S.rvHannah, "overridden", 409],
      [S.rvHannah, "pending", 422],
    ] as const) {
      expect((await send(`/cv-screening-suggestions/${id}/decision`, { decision })).status).toBe(
        status,
      );
    }
  });

  it("denies CV screening decision without an active staff profile", async () => {
    const profile = mockDb.roleProfiles.find((row) => row.id === helenStaffId())!;
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = { ...profile, status: "inactive" };
    const res = await send(`/cv-screening-suggestions/${S.rvSamir}/decision`, {
      decision: "accepted",
    });
    expect(res.status).toBe(403);
    expect(suggestion(S.rvSamir).decision).toBe("pending");
  });
});

describe("M47 recruitment writes — offers", () => {
  it("sends draft, records response, withdraws sent only, and blocks invalid states", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));

    // Planner decision (option 2): withdrawing a draft offer returns 409.
    expect((await send(`/offers/${O.rvHannahDraft}/withdraw`)).status).toBe(409);
    expect(offer(O.rvHannahDraft).status).toBe("draft");

    const origSentAt = offer(O.rvDavidSent).sentAt;
    const withdrawKey = globalThis.crypto.randomUUID();
    const withdrawnRes = await send(`/offers/${O.rvDavidSent}/withdraw`, undefined, {
      key: withdrawKey,
    });
    expect(withdrawnRes.status).toBe(200);
    expect(OfferSchema.parse(await withdrawnRes.json())).toMatchObject({
      id: O.rvDavidSent,
      status: "withdrawn",
      sentAt: origSentAt,
      respondedAt: null,
      updatedAt: "2026-12-08T12:00:00.000Z",
    });
    expect(
      (await send(`/offers/${O.rvDavidSent}/withdraw`, undefined, { key: withdrawKey })).status,
    ).toBe(200);
    for (const [id, opts] of [
      [O.rvDavidSent, {}],
      [O.rvDavidWithdrawn, {}],
      [O.nbMayaAccepted, asNorthbridge],
      [O.nbNadiaDeclined, asNorthbridge],
    ] as const) {
      expect((await send(`/offers/${id}/withdraw`, undefined, opts)).status).toBe(409);
    }

    const sendKey = globalThis.crypto.randomUUID();
    const sentRes = await send(`/offers/${O.rvHannahDraft}/send`, undefined, { key: sendKey });
    expect(sentRes.status).toBe(200);
    const sent = OfferSchema.parse(await sentRes.json());
    expect(sent).toMatchObject({
      status: "sent",
      sentAt: "2026-12-08T12:00:00.000Z",
      updatedAt: "2026-12-08T12:00:00.000Z",
    });
    expect(
      await (await send(`/offers/${O.rvHannahDraft}/send`, undefined, { key: sendKey })).json(),
    ).toEqual(sent);
    expect((await send(`/offers/${O.rvHannahDraft}/send`)).status).toBe(409);

    vi.setSystemTime(new Date("2026-12-08T13:00:00Z"));
    const declinedRes = await send(`/offers/${O.rvHannahDraft}/response`, { status: "declined" });
    expect(declinedRes.status).toBe(200);
    expect(OfferSchema.parse(await declinedRes.json())).toMatchObject({
      status: "declined",
      sentAt: "2026-12-08T12:00:00.000Z",
      respondedAt: "2026-12-08T13:00:00.000Z",
      updatedAt: "2026-12-08T13:00:00.000Z",
    });
    expect((await send(`/offers/${O.rvHannahDraft}/response`, { status: "accepted" })).status).toBe(
      409,
    );
    const withdrawnOfferResp = await send(`/offers/${O.rvDavidWithdrawn}/response`, {
      status: "accepted",
    });
    expect(withdrawnOfferResp.status).toBe(409);
  });
});

describe("M47 recruitment writes — access, isolation and idempotency key", () => {
  const routes = [
    [`/applicants/${A.rvClaire}/stage`, stageBody("screening")],
    [`/cv-screening-suggestions/${S.rvSamir}/decision`, { decision: "accepted" }],
    [`/offers/${O.rvHannahDraft}/send`, undefined],
    [`/offers/${O.rvDavidSent}/response`, { status: "accepted" }],
    [`/offers/${O.rvDavidSent}/withdraw`, undefined],
  ] as const;

  it("denies non-admins, admin without screening.decide, and disabled M47", async () => {
    for (const [path, body] of routes) {
      for (const user of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
      expect((await send(path, body, { key: null })).status).toBe(400);
    }

    for (const role of mockDb.roles.filter(
      (r) => r.id === roleId(rv, "owner") || r.id === roleId(rv, "admin"),
    )) {
      mockDb.roles[mockDb.roles.indexOf(role)] = {
        ...role,
        permissions: role.permissions.filter((p) => p !== "m47.screening.decide"),
      };
    }
    const noDecide = await send(`/cv-screening-suggestions/${S.rvSamir}/decision`, {
      decision: "accepted",
    });
    expect(noDecide.status).toBe(403);

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== rv || row.moduleId !== "M47",
    );
    for (const [path, body] of routes) {
      const off = await send(path, body);
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("hides another tenant's ids with 404 and leaks no personal or salary data", async () => {
    const crossTenant = [
      [`/applicants/${A.nbMaya}/stage`, stageBody("withdrawn")],
      [`/cv-screening-suggestions/${S.nbLucas}/decision`, { decision: "accepted" }],
      [`/offers/${O.nbMayaAccepted}/send`, undefined],
      [`/offers/${O.nbMayaAccepted}/response`, { status: "declined" }],
      [`/offers/${O.nbMayaAccepted}/withdraw`, undefined],
    ] as const;
    for (const [path, body] of crossTenant) {
      const res = await send(path, body);
      expect(res.status).toBe(404);
      const text = await res.text();
      expect(text).not.toMatch(/Maya|Lucas|@|9000000|7800000|cv\.pdf/i);
    }
  });
});
