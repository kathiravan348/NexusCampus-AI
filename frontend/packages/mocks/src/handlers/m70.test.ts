import {
  AlumniEventSchema,
  AlumnusSchema,
  ApiErrorSchema,
  AppealDraftSchema,
  CampaignSchema,
  DonationSchema,
  DonorSegmentSchema,
  EndowmentFundSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, roleId } from "../fixtures";
import { ALUMNUS, CAMPAIGN, ENDOWMENT_FUND } from "../fixtures/ids-stage6-alumni";
import { server } from "../node";
import type { Parser } from "./route";

const nb = TENANT.northbridge;
const paths = [
  "/alumni",
  "/alumni-events",
  "/endowment-funds",
  "/campaigns",
  "/donations",
  "/donor-segments",
  "/appeal-drafts",
] as const;
const AlumniPage = pageSchema(AlumnusSchema);
const EventPage = pageSchema(AlumniEventSchema);
const FundPage = pageSchema(EndowmentFundSchema);
const CampaignPage = pageSchema(CampaignSchema);
const DonationPage = pageSchema(DonationSchema);
const SegmentPage = pageSchema(DonorSegmentSchema);
const DraftPage = pageSchema(AppealDraftSchema);

function roleUser(role: "admin" | "teacher" | "guardian" | "learner", tenantId: string = nb) {
  return mockDb.roleAssignments.find(
    (row) => row.tenantId === tenantId && row.roleId === roleId(tenantId, role),
  )!.userId;
}

function get(path: string, tenantId: string = nb, userId = roleUser("admin", tenantId)) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function read<T>(response: Promise<Response>, schema: Parser<{ items: T[] }>) {
  const result = await response;
  expect(result.status, result.url).toBe(200);
  return schema.parse(await result.json()).items;
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M70 restricted reads", () => {
  it.each([nb, TENANT.riverside])("lists ordered tenant records for %s", async (tenant) => {
    mockDb.alumni.reverse();
    mockDb.alumniEvents.reverse();
    mockDb.endowmentFunds.reverse();
    mockDb.campaigns.reverse();
    mockDb.donations.reverse();
    mockDb.donorSegments.reverse();
    mockDb.appealDrafts.reverse();
    expect(await read(get(paths[0], tenant), AlumniPage)).toEqual(
      ofTenant(mockDb.alumni, tenant).sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(await read(get(paths[1], tenant), EventPage)).toEqual(
      ofTenant(mockDb.alumniEvents, tenant).sort((a, b) => b.startsAt.localeCompare(a.startsAt)),
    );
    expect(await read(get(paths[2], tenant), FundPage)).toEqual(
      ofTenant(mockDb.endowmentFunds, tenant).sort((a, b) => a.name.localeCompare(b.name)),
    );
    expect(await read(get(paths[3], tenant), CampaignPage)).toEqual(
      ofTenant(mockDb.campaigns, tenant).sort((a, b) => b.startsOn.localeCompare(a.startsOn)),
    );
    expect(await read(get(paths[4], tenant), DonationPage)).toEqual(
      ofTenant(mockDb.donations, tenant).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)),
    );
    expect(await read(get(paths[5], tenant), SegmentPage)).toEqual(
      ofTenant(mockDb.donorSegments, tenant).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
    expect(await read(get(paths[6], tenant), DraftPage)).toEqual(
      ofTenant(mockDb.appealDrafts, tenant).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  });

  it("narrows every filter", async () => {
    expect(await read(get("/alumni?status=active"), AlumniPage)).toHaveLength(2);
    expect(await read(get("/alumni?graduationYear=2026"), AlumniPage)).toHaveLength(1);
    expect(await read(get("/alumni?consentToContact=false"), AlumniPage)).toHaveLength(1);
    expect(await read(get("/alumni?consentToContact=true"), AlumniPage)).toHaveLength(2);
    expect(await read(get("/alumni-events?status=completed"), EventPage)).toHaveLength(1);
    expect(await read(get("/alumni-events?mode=online"), EventPage)).toHaveLength(1);
    expect(await read(get("/campaigns?status=live"), CampaignPage)).toHaveLength(1);
    expect(
      await read(get(`/campaigns?fundId=${ENDOWMENT_FUND.nb.library}`), CampaignPage),
    ).toHaveLength(1);
    expect(await read(get("/donations?method=cheque"), DonationPage)).toHaveLength(1);
    expect(
      await read(get(`/donations?campaignId=${CAMPAIGN.nb.library}`), DonationPage),
    ).toHaveLength(2);
    expect(
      await read(get(`/donations?fundId=${ENDOWMENT_FUND.nb.general}`), DonationPage),
    ).toHaveLength(1);
    expect(await read(get("/donor-segments?decision=pending"), SegmentPage)).toHaveLength(1);
    expect(await read(get("/appeal-drafts?decision=edited"), DraftPage)).toHaveLength(1);
    expect(
      await read(get(`/appeal-drafts?campaignId=${CAMPAIGN.nb.library}`), DraftPage),
    ).toHaveLength(1);
  });

  it("masks contact details and filters segment membership at read time", async () => {
    const jordan = mockDb.alumni.find((row) => row.id === ALUMNUS.nb.jordan)!;
    jordan.consentToContact = false;
    jordan.consentAt = null;
    jordan.phone = "+12025550123";
    const rows = await read(get("/alumni?consentToContact=false"), AlumniPage);
    expect(rows.find((row) => row.id === jordan.id)).toMatchObject({ email: null, phone: null });
    expect(jordan.email).not.toBeNull();
    const segments = await read(get("/donor-segments"), SegmentPage);
    expect(segments).toHaveLength(1);
    expect(segments[0]!.alumnusIds).toEqual([ALUMNUS.nb.maren]);
  });

  it("audits exactly one ids-only event per successful donation read", async () => {
    const before = mockDb.auditEvents.length;
    await read(get("/donations"), DonationPage);
    expect(mockDb.auditEvents).toHaveLength(before + 1);
    const event = mockDb.auditEvents.at(-1)!;
    expect(event).toMatchObject({
      tenantId: nb,
      actorId: roleUser("admin"),
      moduleId: "M70",
      action: "m70.donation.read",
      targetType: "donation",
      targetId: null,
      changes: [],
    });
    const serialized = JSON.stringify(event);
    for (const row of mockDb.donations) {
      if (row.providerReference) expect(serialized).not.toContain(row.providerReference);
      if (row.donorName) expect(serialized).not.toContain(row.donorName);
    }
    for (const row of mockDb.alumni) {
      expect(serialized).not.toContain(row.name);
      if (row.email) expect(serialized).not.toContain(row.email);
    }
  });

  it("denies unprivileged roles, alumni-only viewers and non-entitled tenants without audit", async () => {
    const before = mockDb.auditEvents.length;
    for (const role of ["teacher", "guardian", "learner"] as const) {
      const userId = roleUser(role);
      mockDb.users.find((row) => row.id === userId)!.status = "active";
      mockDb.roleAssignments = mockDb.roleAssignments.filter(
        (row) => row.userId !== userId || row.roleId === roleId(nb, role),
      );
      for (const path of paths) {
        const response = await get(path, nb, userId);
        expect(response.status).toBe(403);
        expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("forbidden");
      }
    }
    const teacher = roleUser("teacher");
    const teacherRole = mockDb.roles.find((row) => row.id === roleId(nb, "teacher"))!;
    const customRole = {
      ...teacherRole,
      id: "role-nb-alumni-reader",
      system: false,
      permissions: ["m70.alumni.read"],
    };
    mockDb.roles.push(customRole);
    const assignment = mockDb.roleAssignments.find((row) => row.userId === teacher)!;
    assignment.roleId = customRole.id;
    expect((await get("/alumni", nb, teacher)).status).toBe(200);
    expect((await get("/donations", nb, teacher)).status).toBe(403);
    for (const path of paths) {
      const response = await get(path, TENANT.littleSteps);
      expect(response.status).toBe(403);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("module_disabled");
    }
    expect(mockDb.auditEvents).toHaveLength(before);
  });

  it.each([
    ["/alumni?status=private-value", 400],
    ["/alumni?graduationYear=private-value", 400],
    ["/alumni?consentToContact=private-value", 400],
    ["/alumni-events?status=private-value", 400],
    ["/alumni-events?mode=private-value", 400],
    ["/campaigns?status=private-value", 400],
    ["/campaigns?fundId=", 400],
    ["/donations?campaignId=", 400],
    ["/donations?fundId=", 400],
    ["/donations?method=private-value", 400],
    ["/donations?page=private-value", 400],
    ["/donor-segments?decision=private-value", 400],
    ["/appeal-drafts?decision=private-value", 400],
    ["/appeal-drafts?campaignId=", 400],
    [`/campaigns?fundId=${ENDOWMENT_FUND.rv.learning}`, 404],
    [`/donations?fundId=${ENDOWMENT_FUND.rv.learning}`, 404],
    [`/donations?campaignId=${CAMPAIGN.rv.learning}`, 404],
    [`/appeal-drafts?campaignId=${CAMPAIGN.rv.learning}`, 404],
    ["/donations?campaignId=private-value", 404],
  ] as const)("rejects %s without echo or audit", async (path, status) => {
    const before = mockDb.auditEvents.length;
    const response = await get(path);
    expect(response.status).toBe(status);
    const body = ApiErrorSchema.parse(await response.json());
    expect(JSON.stringify(body)).not.toContain("private-value");
    expect(body.error.code).toBe(status === 400 ? "invalid_request" : "not_found");
    expect(mockDb.auditEvents).toHaveLength(before);
  });
});
