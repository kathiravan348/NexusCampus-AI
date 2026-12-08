import {
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  PERSON,
  ROLE_PROFILES,
  SERVICE_CATALOGUE_ITEM as CAT,
  SERVICE_DESK_AI_SUGGESTION as AI,
  SERVICE_REQUEST as REQ,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const { littleSteps: ls, riverside: rv, northbridge: nb, apex: ax } = TENANT;
const BASE = "http://localhost/api/v1";
const staffId = (tenantId: string, personId: string) =>
  ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  )!.id;

let seq = 0;
const nextKey = () => `k-m63-${++seq}`;
const get = (path: string, userId: string = USER.rvHelen, tenantId: string = rv) =>
  fetch(`${BASE}${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });

function post(
  path: string,
  body: unknown,
  opts: { userId?: string; tenantId?: string; key?: string | null } = {},
) {
  const { userId = USER.rvHelen, tenantId = rv, key = nextKey() } = opts;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    [MOCK_HEADER.tenant]: tenantId,
    [MOCK_HEADER.user]: userId,
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`${BASE}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
}

const reqPayload = (overrides: Record<string, unknown> = {}) => ({
  clientId: "11111111-1111-4111-8111-111111111111",
  kind: "request",
  catalogueItemId: CAT.rvIt,
  anonymous: false,
  subject: "Projector cable",
  body: "Need a spare HDMI cable for Room 4.",
  namedPersonIds: [] as string[],
  attachmentFileIds: [] as string[],
  ...overrides,
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M63 write handlers", () => {
  it("raises requests with clientId dedupe and hides anonymous grievances", async () => {
    const before = mockDb.serviceRequests.length;
    const body = reqPayload();
    const res1 = await post("/service-requests", body, { userId: USER.rvOliver });
    expect(res1.status).toBe(201);
    const created = ServiceRequestSchema.parse(await res1.json());
    expect(created).toMatchObject({
      status: "open",
      priority: "normal",
      raisedByPersonId: PERSON.rvOliver,
      reference: "SR-0003",
    });
    expect((Date.parse(created.dueBy) - Date.parse(created.createdAt)) / 3_600_000).toBe(24);
    expect(mockDb.serviceRequests).toHaveLength(before + 1);

    const res2 = await post("/service-requests", body, { userId: USER.rvOliver });
    expect(res2.status).toBe(200);
    expect(ServiceRequestSchema.parse(await res2.json()).id).toBe(created.id);
    expect(mockDb.serviceRequests).toHaveLength(before + 1);

    const grvPayload = reqPayload({
      clientId: "22222222-2222-4222-8222-222222222222",
      kind: "grievance",
      catalogueItemId: null,
      anonymous: true,
      subject: "Confidential report",
      body: "Sensitive grievance details.",
      namedPersonIds: [PERSON.rvTom],
    });
    const grvRes = await post("/service-requests", grvPayload, { userId: USER.rvOliver });
    expect(grvRes.status).toBe(201);
    const grv = ServiceRequestSchema.parse(await grvRes.json());
    expect(grv.raisedByPersonId).toBeNull();
    expect((Date.parse(grv.dueBy) - Date.parse(grv.createdAt)) / 3_600_000).toBe(72);
    expect((await get(`/service-requests/${grv.id}`, USER.rvOliver)).status).toBe(404);
    expect((await get(`/service-requests/${grv.id}`, USER.rvHelen)).status).toBe(200);
  });

  it("rejects non-grievance anonymous and unknown namedPersonIds without echo", async () => {
    const anonPayload = reqPayload({
      anonymous: true,
      subject: "SecretSubject99",
      body: "SecretBody99",
    });
    const badAnon = await post("/service-requests", anonPayload, { userId: USER.rvOliver });
    expect(badAnon.status).toBe(422);
    expect(await badAnon.text()).not.toMatch(/SecretSubject99|SecretBody99/);

    const unknownId = "person-secret-unknown-999";
    const namedPayload = reqPayload({
      clientId: "33333333-3333-4333-8333-333333333333",
      kind: "grievance",
      catalogueItemId: null,
      namedPersonIds: [unknownId],
    });
    const badNamed = await post("/service-requests", namedPayload, { userId: USER.rvOliver });
    expect(badNamed.status).toBe(422);
    const json = await badNamed.json();
    expect(json.error.details).toEqual([
      { path: "namedPersonIds", message: "Invalid service desk field" },
    ]);
    expect(JSON.stringify(json)).not.toContain(unknownId);
  });

  it("enforces comment visibility, firstRespondedAt, closed 409 and other 404", async () => {
    const cPath = `/service-requests/${REQ.rvTablet}/comments`;
    const reqC = (text: string, visibility: "requester" | "internal" = "requester") => ({
      text,
      visibility,
    });
    const badVis = await post(cPath, reqC("Internal", "internal"), { userId: USER.rvOliver });
    expect(badVis.status).toBe(422);
    expect((await badVis.json()).error.details[0]?.path).toBe("visibility");

    const okReq = await post(cPath, reqC("Still seeing prompt."), { userId: USER.rvOliver });
    expect(okReq.status).toBe(201);
    expect(ServiceRequestEventSchema.parse(await okReq.json())).toMatchObject({
      kind: "comment",
      actorPersonId: PERSON.rvOliver,
    });

    expect((await post(cPath, reqC("Not mine"), { userId: USER.rvGrace })).status).toBe(404);
    const mgr = await post(`/service-requests/${REQ.nbLabNoise}/comments`, reqC("Checking."), {
      userId: USER.nbRobert,
      tenantId: nb,
    });
    expect(mgr.status).toBe(201);
    const lab = mockDb.serviceRequests.find((r) => r.id === REQ.nbLabNoise);
    expect(lab?.firstRespondedAt).not.toBeNull();

    const closed = await post(`/service-requests/${REQ.lsReceipt}/comments`, reqC("Late"), {
      userId: USER.lsPriya,
      tenantId: ls,
    });
    expect(closed.status).toBe(409);
    const withdrawn = await post(`/service-requests/${REQ.axBrochure}/comments`, reqC("Late"), {
      userId: USER.axKarthik,
      tenantId: ax,
    });
    expect(withdrawn.status).toBe(409);
  });

  it("blocks assigning named people and hides grievances from named managers", async () => {
    const tomProfile = staffId(rv, PERSON.rvTom);
    const amiraProfile = staffId(rv, PERSON.rvAmira);
    const badAssign = await post(`/service-requests/${REQ.rvGrievance}/assign`, {
      staffProfileId: tomProfile,
    });
    expect(badAssign.status).toBe(422);
    const badJson = await badAssign.json();
    expect(badJson.error.details[0]?.path).toBe("staffProfileId");
    expect(JSON.stringify(badJson)).not.toContain(tomProfile);

    const okAssign = await post(`/service-requests/${REQ.rvGrievance}/assign`, {
      staffProfileId: amiraProfile,
    });
    expect(okAssign.status).toBe(200);
    expect(ServiceRequestSchema.parse(await okAssign.json()).assignedToStaffProfileId).toBe(
      amiraProfile,
    );
    expect(mockDb.serviceRequestEvents.at(-1)).toMatchObject({
      kind: "assignment",
      visibility: "internal",
    });

    const helen = mockDb.users.find((u) => u.id === USER.rvHelen);
    if (helen) helen.personId = PERSON.rvTom;
    const sampleAi = mockDb.serviceDeskAiSuggestions.find((s) => s.id === AI.rvTabletTriage)!;
    mockDb.serviceDeskAiSuggestions.push({
      ...sampleAi,
      id: "sai-rv-grv-hidden",
      serviceRequestId: REQ.rvGrievance,
      decision: "pending",
      decidedByStaffProfileId: null,
      decidedAt: null,
    });
    const writes = [
      post(`/service-requests/${REQ.rvGrievance}/comments`, { text: "x", visibility: "internal" }),
      post(`/service-requests/${REQ.rvGrievance}/assign`, { staffProfileId: amiraProfile }),
      post(`/service-requests/${REQ.rvGrievance}/status`, { toStatus: "resolved", note: null }),
      post("/service-desk-ai-suggestions/sai-rv-grv-hidden/decision", {
        decision: "rejected",
        editedText: null,
      }),
    ];
    for (const res of await Promise.all(writes)) expect(res.status).toBe(404);
  });

  it("enforces status transitions, resolvedAt and requester withdraw-only", async () => {
    const lsOpts = { userId: USER.lsPriya, tenantId: ls };
    const axOpts = { userId: USER.axArun, tenantId: ax };
    const closeRes = await post(
      `/service-requests/${REQ.lsDietary}/status`,
      { toStatus: "closed", note: "Confirmed." },
      lsOpts,
    );
    expect(closeRes.status).toBe(200);
    expect(ServiceRequestSchema.parse(await closeRes.json()).resolvedAt).not.toBeNull();
    expect(mockDb.serviceRequestEvents.at(-1)).toMatchObject({
      kind: "status_change",
      visibility: "requester",
      fromStatus: "resolved",
      toStatus: "closed",
      text: "Confirmed.",
    });

    const reopen = await post(
      `/service-requests/${REQ.lsDietary}/status`,
      { toStatus: "open", note: null },
      lsOpts,
    );
    expect(reopen.status).toBe(409);

    const resolve = await post(
      `/service-requests/${REQ.axBatch}/status`,
      { toStatus: "resolved", note: null },
      axOpts,
    );
    expect([403, 404]).toContain(resolve.status);
    expect(mockDb.serviceRequests.find((r) => r.id === REQ.axBatch)?.status).toBe("open");

    const withdraw = await post(
      `/service-requests/${REQ.axBatch}/status`,
      { toStatus: "withdrawn", note: "Done." },
      axOpts,
    );
    expect(withdraw.status).toBe(200);
    expect(ServiceRequestSchema.parse(await withdraw.json()).status).toBe("withdrawn");

    const other = await post(
      `/service-requests/${REQ.rvTablet}/status`,
      { toStatus: "withdrawn", note: null },
      { userId: USER.rvGrace },
    );
    expect(other.status).toBe(404);
  });

  it("enforces AI decisions, replay, cross-tenant 404, roles and entitlement", async () => {
    const reqBefore = structuredClone(mockDb.serviceRequests.find((r) => r.id === REQ.nbLabNoise));
    const aiPath = `/service-desk-ai-suggestions/${AI.nbLabNoiseTriage}/decision`;
    const nbOpts = { userId: USER.nbRobert, tenantId: nb };
    const accept = { decision: "accepted", editedText: null };
    const first = await post(aiPath, accept, { ...nbOpts, key: "idemp-1" });
    expect(first.status).toBe(200);
    const decided = ServiceDeskAiSuggestionSchema.parse(await first.json());
    expect(decided.decidedByStaffProfileId).toBe(staffId(nb, PERSON.nbRobert));
    expect(mockDb.serviceRequests.find((r) => r.id === REQ.nbLabNoise)).toEqual(reqBefore);

    const replay = await post(aiPath, accept, { ...nbOpts, key: "idemp-1" });
    expect(replay.status).toBe(200);
    expect((await replay.json()).decidedAt).toBe(decided.decidedAt);

    const twice = await post(aiPath, { decision: "rejected", editedText: null }, nbOpts);
    expect(twice.status).toBe(409);

    const xTenant = await post(`/service-requests/${REQ.nbLabNoise}/comments`, {
      text: "x",
      visibility: "internal",
    });
    expect(xTenant.status).toBe(404);
    expect((await post("/service-requests", reqPayload(), { key: null })).status).toBe(400);

    for (const role of mockDb.roles) {
      if (role.tenantId === rv) {
        role.permissions = role.permissions.filter(
          (p) => p !== "m63.ticket.create" && p !== "m63.ticket.manage",
        );
      }
    }
    const noPerm = await post(`/service-requests/${REQ.rvTablet}/comments`, {
      text: "x",
      visibility: "requester",
    });
    expect(noPerm.status).toBe(403);
    expect((await post("/service-requests", reqPayload())).status).toBe(403);

    resetMockDb();
    mockDb.entitlements = mockDb.entitlements.filter(
      (e) => !(e.tenantId === rv && e.moduleId === "M63"),
    );
    const disabled = await post(`/service-requests/${REQ.rvTablet}/status`, {
      toStatus: "resolved",
      note: null,
    });
    expect(disabled.status).toBe(403);
    expect(await disabled.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
