import {
  InterviewSchema,
  JobPostSchema,
  OnboardingTaskSchema,
  PositionSchema,
  StaffEmploymentSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  INTERVIEW as I,
  JOB_POST as J,
  ONBOARDING_TASK as T,
  PERSON,
  POSITION as P,
  STAFF_EMPLOYMENT as E,
  TENANT,
  USER,
  roleId,
} from "../fixtures";
import { server } from "../node";

const rv = TENANT.riverside;
const asLittleSteps = { user: USER.lsPriya, tenant: TENANT.littleSteps };
const asNorthbridge = { user: USER.nbRobert, tenant: TENANT.northbridge };
const asApex = { user: USER.axKarthik, tenant: TENANT.apex };
const asHarmony = { user: USER.hmWeiLing, tenant: TENANT.harmony };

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

const staffProfileId = (tenantId: string, personId: string) =>
  mockDb.roleProfiles.find(
    (row) => row.tenantId === tenantId && row.personId === personId && row.kind === "staff",
  )!.id;

const empBody = (
  status: string,
  leftReason: string | null = null,
  endDate: string | null = null,
) => ({ status, leftReason, endDate });

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M47 staff writes — onboarding tasks", () => {
  it("ticks an open task with decider and time, replays by key, and rejects done", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T10:00:00Z"));
    const key = globalThis.crypto.randomUUID();
    const res = await send(`/onboarding-tasks/${T.lsTraining}/done`, undefined, {
      ...asLittleSteps,
      key,
    });
    expect(res.status).toBe(200);
    const done = OnboardingTaskSchema.parse(await res.json());
    expect(done).toMatchObject({
      id: T.lsTraining,
      doneAt: "2026-12-08T10:00:00.000Z",
      doneByStaffProfileId: staffProfileId(TENANT.littleSteps, PERSON.lsPriya),
    });

    vi.setSystemTime(new Date("2026-12-08T10:05:00Z"));
    const replay = await send(`/onboarding-tasks/${T.lsTraining}/done`, undefined, {
      ...asLittleSteps,
      key,
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(done);

    for (const id of [T.lsTraining, T.lsDocument]) {
      const conflict = await send(`/onboarding-tasks/${id}/done`, undefined, asLittleSteps);
      expect(conflict.status).toBe(409);
      expect(await conflict.json()).toMatchObject({ error: { code: "conflict" } });
    }
  });

  it("denies ticking a task without an active staff profile (403)", async () => {
    const id = staffProfileId(TENANT.littleSteps, PERSON.lsPriya);
    const profile = mockDb.roleProfiles.find((row) => row.id === id)!;
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = { ...profile, status: "inactive" };
    const res = await send(`/onboarding-tasks/${T.lsTraining}/done`, undefined, asLittleSteps);
    expect(res.status).toBe(403);
    expect(mockDb.onboardingTasks.find((row) => row.id === T.lsTraining)?.doneAt).toBeNull();
  });
});

describe("M47 staff writes — positions and employments", () => {
  it("freezes, reopens and closes positions, blocking same or closed status (409)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T11:00:00Z"));
    const key = globalThis.crypto.randomUUID();

    const frozenRes = await send(`/positions/${P.rvTeacher}/status`, { status: "frozen" }, { key });
    expect(frozenRes.status).toBe(200);
    const frozen = PositionSchema.parse(await frozenRes.json());
    expect(frozen).toMatchObject({ status: "frozen", updatedAt: "2026-12-08T11:00:00.000Z" });

    const replay = await send(`/positions/${P.rvTeacher}/status`, { status: "closed" }, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(frozen);

    expect((await send(`/positions/${P.rvTeacher}/status`, { status: "frozen" })).status).toBe(409);
    const openRes = await send(`/positions/${P.rvTeacher}/status`, { status: "open" });
    expect(openRes.status).toBe(200);
    expect(PositionSchema.parse(await openRes.json()).status).toBe("open");

    expect((await send(`/positions/${P.rvTeacher}/status`, { status: "closed" })).status).toBe(200);
    expect((await send(`/positions/${P.rvLabTech}/status`, { status: "closed" })).status).toBe(200);
    for (const status of ["open", "frozen", "closed"] as const) {
      expect((await send(`/positions/${P.rvPrincipal}/status`, { status })).status).toBe(409);
    }

    const secret = "salary-secret-999";
    const bad = await send(`/positions/${P.rvTeacher}/status`, { status: "open", note: secret });
    expect(bad.status).toBe(422);
    expect(await bad.text()).not.toContain(secret);
  });

  it("moves employment statuses, checks left fields and dates, and blocks left", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
    const lsStatus = `/staff-employments/${E.lsArjun}/status`;
    const tomStatus = `/staff-employments/${E.rvTom}/status`;
    const hmStatus = `/staff-employments/${E.hmPriya}/status`;

    expect(
      (await send(lsStatus, empBody("left", "resigned", "2026-12-08"), asLittleSteps)).status,
    ).toBe(409);
    expect((await send(lsStatus, empBody("active"), asLittleSteps)).status).toBe(200);
    expect((await send(lsStatus, empBody("on_notice"), asLittleSteps)).status).toBe(200);

    const amiraNotice = await send(`/staff-employments/${E.rvAmira}/status`, empBody("on_notice"));
    expect(amiraNotice.status).toBe(200);
    expect(StaffEmploymentSchema.parse(await amiraNotice.json())).toMatchObject({
      status: "on_notice",
      endDate: "2027-07-21",
    });

    const secret = "iban-GB99SECRET";
    expect((await send(tomStatus, empBody("left", null, "2026-12-08"))).status).toBe(422);
    const badExtra = await send(tomStatus, {
      ...empBody("left", "resigned", "2026-12-08"),
      bank: secret,
    });
    expect(badExtra.status).toBe(422);
    expect(await badExtra.text()).not.toContain(secret);
    expect((await send(tomStatus, empBody("left", "resigned", "2026-08-31"))).status).toBe(422);

    const key = globalThis.crypto.randomUUID();
    const leftRes = await send(tomStatus, empBody("left", "resigned", "2026-12-08"), { key });
    expect(leftRes.status).toBe(200);
    const left = StaffEmploymentSchema.parse(await leftRes.json());
    expect(left).toMatchObject({
      status: "left",
      leftReason: "resigned",
      endDate: "2026-12-08",
      updatedAt: "2026-12-08T12:00:00.000Z",
    });
    const replay = await send(tomStatus, empBody("on_notice"), { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(left);

    const axStatus = `/staff-employments/${E.axSuresh}/status`;
    expect((await send(axStatus, empBody("active"), asApex)).status).toBe(409);
    expect((await send(hmStatus, empBody("active"), asHarmony)).status).toBe(409);
    expect((await send(hmStatus, empBody("left", "retired", "2026-12-08"), asHarmony)).status).toBe(
      409,
    );
  });
});

describe("M47 hiring writes — job posts and interviews", () => {
  it("publishes and closes job posts and blocks wrong states (409)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T13:00:00Z"));
    expect((await send(`/job-posts/${J.rvLabTech}/close`)).status).toBe(409);

    const pubKey = globalThis.crypto.randomUUID();
    const pubRes = await send(`/job-posts/${J.rvLabTech}/publish`, undefined, { key: pubKey });
    expect(pubRes.status).toBe(200);
    const published = JobPostSchema.parse(await pubRes.json());
    expect(published).toMatchObject({
      status: "published",
      publishedAt: "2026-12-08T13:00:00.000Z",
      updatedAt: "2026-12-08T13:00:00.000Z",
    });
    expect(
      await (await send(`/job-posts/${J.rvLabTech}/publish`, undefined, { key: pubKey })).json(),
    ).toEqual(published);
    expect((await send(`/job-posts/${J.rvLabTech}/publish`)).status).toBe(409);

    vi.setSystemTime(new Date("2026-12-08T14:00:00Z"));
    const closeRes = await send(`/job-posts/${J.rvLabTech}/close`);
    expect(closeRes.status).toBe(200);
    expect(JobPostSchema.parse(await closeRes.json())).toMatchObject({
      status: "closed",
      publishedAt: "2026-12-08T13:00:00.000Z",
      updatedAt: "2026-12-08T14:00:00.000Z",
    });
    expect(
      (await send(`/job-posts/${J.nbVisiting}/publish`, undefined, asNorthbridge)).status,
    ).toBe(409);
    expect((await send(`/job-posts/${J.nbVisiting}/close`, undefined, asNorthbridge)).status).toBe(
      409,
    );
  });

  it("records interview outcomes, checks panel scorers, and blocks non-scheduled", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-08T15:00:00Z"));
    const helenId = staffProfileId(rv, PERSON.rvHelen);
    const outcomePath = `/interviews/${I.rvHannahScheduled}/outcome`;

    const missingRec = await send(outcomePath, {
      status: "done",
      scores: [],
      recommendation: null,
    });
    expect(missingRec.status).toBe(422);
    const outside = await send(outcomePath, {
      status: "done",
      scores: [{ criterion: "Clarity", staffProfileId: "rp-outsider", score: 4 }],
      recommendation: "hire",
    });
    expect(outside.status).toBe(422);
    expect(await outside.text()).not.toContain("rp-outsider");

    const key = globalThis.crypto.randomUUID();
    const res = await send(
      outcomePath,
      {
        status: "done",
        scores: [{ criterion: "Lesson demo", staffProfileId: helenId, score: 5 }],
        recommendation: "hire",
      },
      { key },
    );
    expect(res.status).toBe(200);
    const recorded = InterviewSchema.parse(await res.json());
    expect(recorded).toMatchObject({
      status: "done",
      recommendation: "hire",
      updatedAt: "2026-12-08T15:00:00.000Z",
    });
    const replay = await send(
      outcomePath,
      { status: "no_show", scores: [], recommendation: null },
      { key },
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(recorded);

    const cancelled = { status: "cancelled", scores: [], recommendation: null };
    for (const [id, opts] of [
      [I.rvHannahScheduled, {}],
      [I.rvDavidDone, {}],
      [I.nbOwenNoShow, asNorthbridge],
      [I.nbNadiaCancelled, asNorthbridge],
    ] as const) {
      expect((await send(`/interviews/${id}/outcome`, cancelled, opts)).status).toBe(409);
    }
  });
});

describe("M47 staff and hiring writes — access, isolation and idempotency key", () => {
  const noShow = { status: "no_show", scores: [], recommendation: null };
  const routes = [
    [`/onboarding-tasks/${T.lsTraining}/done`, undefined, asLittleSteps],
    [`/positions/${P.rvTeacher}/status`, { status: "frozen" }, {}],
    [`/staff-employments/${E.rvTom}/status`, empBody("on_notice"), {}],
    [`/job-posts/${J.rvLabTech}/publish`, undefined, {}],
    [`/job-posts/${J.rvTeacher}/close`, undefined, {}],
    [`/interviews/${I.rvHannahScheduled}/outcome`, noShow, {}],
  ] as const;

  it("denies non-admins, missing permission, missing key and disabled M47", async () => {
    for (const [path, body, opts] of routes) {
      for (const user of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
      expect((await send(path, body, { ...opts, key: null })).status).toBe(400);
    }

    for (const role of mockDb.roles.filter(
      (r) => r.id === roleId(rv, "owner") || r.id === roleId(rv, "admin"),
    )) {
      mockDb.roles[mockDb.roles.indexOf(role)] = {
        ...role,
        permissions: role.permissions.filter((p) => p !== "m47.staff.manage"),
      };
    }
    expect((await send(`/positions/${P.rvTeacher}/status`, { status: "frozen" })).status).toBe(403);
    expect((await send(`/job-posts/${J.rvLabTech}/publish`)).status).toBe(200);

    mockDb.entitlements = mockDb.entitlements.filter(
      (row) =>
        row.moduleId !== "M47" || (row.tenantId !== rv && row.tenantId !== TENANT.littleSteps),
    );
    for (const [path, body, opts] of routes) {
      const off = await send(path, body, opts);
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });

  it("hides another tenant's ids with 404 and leaks no names or personal data", async () => {
    const crossTenant = [
      [`/onboarding-tasks/${T.lsTraining}/done`, undefined],
      [`/positions/${P.nbLecturer}/status`, { status: "frozen" }],
      [`/staff-employments/${E.nbElena}/status`, empBody("on_notice")],
      [`/job-posts/${J.nbLecturer}/publish`, undefined],
      [`/job-posts/${J.nbLecturer}/close`, undefined],
      [`/interviews/${I.nbMayaDone}/outcome`, noShow],
    ] as const;
    for (const [path, body] of crossTenant) {
      const res = await send(path, body);
      expect(res.status).toBe(404);
      expect(await res.text()).not.toMatch(/Arjun|Elena|Maya|Lecturer|@|4302/i);
    }
  });
});
