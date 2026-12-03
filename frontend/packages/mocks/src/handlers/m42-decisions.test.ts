import { ElectiveRegistrationSchema, PathAdviceSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ELECTIVE_REGISTRATION as ELR,
  PATH_ADVICE_ID,
  PERSON,
  REGISTRATION_WINDOW,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const nb = TENANT.northbridge;

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(path: string, body: unknown = undefined, options: SendOptions = {}) {
  const { user = USER.nbRobert, tenant = nb, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

function read(path: string, user: string = USER.nbRobert) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: nb, [MOCK_HEADER.user]: user },
  });
}

const robertStaff = () =>
  mockDb.roleProfiles.find(
    (row) => row.tenantId === nb && row.kind === "staff" && row.personId === PERSON.nbRobert,
  )!;
const registration = (id: string) => mockDb.electiveRegistrations.find((row) => row.id === id)!;
const advice = (id: string) => mockDb.pathAdvice.find((row) => row.id === id)!;
const decide = (id: string) => `/elective-registrations/${id}/decision`;
const review = (id: string) => `/path-advice/${id}/review`;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M42 registrar writes — staff", () => {
  it("confirms a submitted registration and replays the key without a second change", async () => {
    const before = registration(ELR.nbSubmitted);
    const key = globalThis.crypto.randomUUID();
    const res = await send(decide(ELR.nbSubmitted), { status: "confirmed" }, { key });
    expect(res.status).toBe(200);
    const confirmed = ElectiveRegistrationSchema.parse(await res.json());
    expect(confirmed).toMatchObject({
      status: "confirmed",
      decidedByStaffProfileId: robertStaff().id,
      choices: before.choices,
      clientId: before.clientId,
      submittedAt: before.submittedAt,
    });
    expect(confirmed.decidedAt).not.toBeNull();

    const replay = await send(decide(ELR.nbSubmitted), { status: "rejected" }, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(confirmed);
    expect(registration(ELR.nbSubmitted).status).toBe("confirmed");
  });

  it("waitlists then confirms, and rejects a waitlisted registration", async () => {
    const waitlisted = await send(decide(ELR.nbSubmitted), { status: "waitlisted" });
    expect(waitlisted.status).toBe(200);
    expect(await waitlisted.json()).toMatchObject({
      status: "waitlisted",
      decidedByStaffProfileId: null,
      decidedAt: null,
    });
    expect((await send(decide(ELR.nbSubmitted), { status: "waitlisted" })).status).toBe(409);
    expect((await send(decide(ELR.nbSubmitted), { status: "confirmed" })).status).toBe(200);
    expect(registration(ELR.nbSubmitted).status).toBe("confirmed");

    const rejected = await send(decide(ELR.nbWaitlisted), { status: "rejected" });
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toMatchObject({
      status: "rejected",
      decidedByStaffProfileId: robertStaff().id,
    });
  });

  it("returns 409 for decided, withdrawn and draft-window registrations", async () => {
    for (const id of [ELR.nbConfirmed, ELR.nbRejected, ELR.nbWithdrawn]) {
      expect((await send(decide(id), { status: "confirmed" })).status).toBe(409);
    }
    const draft = {
      ...registration(ELR.nbSubmitted),
      id: "elr-nb-draft-window",
      windowId: REGISTRATION_WINDOW.nbSpringDraft,
    };
    mockDb.electiveRegistrations.push(draft);
    expect((await send(decide(draft.id), { status: "confirmed" })).status).toBe(409);
    expect(registration(draft.id).status).toBe("submitted");
  });

  it("reviews draft advice once, keeps its AI content and shows it to staff who cannot decide", async () => {
    const before = advice(PATH_ADVICE_ID.nbDraft);
    // Learners have no M42 read in Stage 4 (D95); a teacher sees reviewed advice only.
    const teacherView = async () =>
      ((await (await read("/path-advice", USER.nbElena)).json()) as { items: { id: string }[] })
        .items;
    expect((await teacherView()).map((row) => row.id)).not.toContain(PATH_ADVICE_ID.nbDraft);

    const key = globalThis.crypto.randomUUID();
    const res = await send(review(PATH_ADVICE_ID.nbDraft), undefined, { key });
    expect(res.status).toBe(200);
    const reviewed = PathAdviceSchema.parse(await res.json());
    expect(reviewed).toMatchObject({
      status: "reviewed",
      reviewedByStaffProfileId: robertStaff().id,
      aiGenerated: true,
      tier: before.tier,
      suggestions: before.suggestions,
      warnings: before.warnings,
    });
    expect((await teacherView()).map((row) => row.id)).toContain(PATH_ADVICE_ID.nbDraft);
    expect((await send(review(PATH_ADVICE_ID.nbDraft), undefined, { key })).status).toBe(200);
    expect((await send(review(PATH_ADVICE_ID.nbDraft))).status).toBe(409);
    expect((await send(review(PATH_ADVICE_ID.nbReviewed))).status).toBe(409);
    // Reviewing advice registers nothing.
    expect(mockDb.electiveRegistrations.filter((row) => row.tenantId === nb)).toHaveLength(5);
  });

  it("rejects invalid bodies without echoing the input", async () => {
    const secret = "learner-private-text";
    for (const body of [
      { status: "withdrawn" },
      { status: "confirmed", note: secret },
      { status: "confirmed", decidedByStaffProfileId: secret },
      undefined,
    ]) {
      const res = await send(decide(ELR.nbSubmitted), body);
      expect(res.status).toBe(422);
      const text = await res.text();
      expect(text).toContain("Invalid higher education field");
      expect(text).not.toContain(secret);
    }
    expect(registration(ELR.nbSubmitted).status).toBe("submitted");
  });
});

describe("M42 registrar writes — deny", () => {
  const routes = [
    [decide(ELR.nbSubmitted), { status: "confirmed" }],
    [review(PATH_ADVICE_ID.nbDraft), undefined],
  ] as const;

  it("denies teachers, learners and guardians, and a tenant without M42 first", async () => {
    for (const [path, body] of routes) {
      for (const user of [USER.nbElena, USER.nbJordan, USER.nbPatricia]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
      const off = await send(path, body, { user: USER.rvHelen, tenant: TENANT.riverside });
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    expect(registration(ELR.nbSubmitted).status).toBe("submitted");
    expect(advice(PATH_ADVICE_ID.nbDraft).status).toBe("draft");
  });

  it("denies a staff profile that ended yesterday in the institution's zone (D103)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 03:00 UTC on 21 Nov is still 20 Nov in Northbridge's zone (New York, behind UTC).
    vi.setSystemTime(new Date("2026-11-21T03:00:00Z"));
    const today = tenantDate(nb);
    expect(today).toBe("2026-11-20");
    const profile = robertStaff();
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = {
      ...profile,
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-11-19",
    };
    for (const [path, body] of routes) {
      expect((await send(path, body)).status).toBe(403);
    }
  });

  it("hides other tenants' rows and needs an Idempotency-Key", async () => {
    mockDb.electiveRegistrations.push({
      ...registration(ELR.nbSubmitted),
      id: "elr-rv-other",
      tenantId: TENANT.riverside,
    });
    mockDb.pathAdvice.push({
      ...advice(PATH_ADVICE_ID.nbDraft),
      id: "pad-rv-other",
      tenantId: TENANT.riverside,
    });
    expect((await send(decide("elr-rv-other"), { status: "confirmed" })).status).toBe(404);
    expect((await send(review("pad-rv-other"))).status).toBe(404);
    const missing = await send(decide(ELR.nbSubmitted), { status: "confirmed" }, { key: null });
    expect(missing.status).toBe(400);
    expect((await send(review(PATH_ADVICE_ID.nbDraft), undefined, { key: null })).status).toBe(400);
    expect(registration(ELR.nbSubmitted).status).toBe("submitted");
    expect(advice(PATH_ADVICE_ID.nbDraft).status).toBe("draft");
  });
});
