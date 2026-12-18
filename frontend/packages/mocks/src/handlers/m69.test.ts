import {
  ApiErrorSchema,
  CreditTransferSchema,
  ExchangeAgreementSchema,
  ExchangeEnrolmentSchema,
  InternationalProfileSchema,
  MobilityChecklistSchema,
  VisaRecordSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER, ofTenant } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, roleId } from "../fixtures";
import { EXCHANGE_AGREEMENT, INTL_PROFILE, VISA } from "../fixtures/ids-stage6-international";
import { server } from "../node";
import type { Parser } from "./route";

const nb = TENANT.northbridge;
const paths = [
  "/international-profiles",
  "/visa-records",
  "/exchange-agreements",
  "/exchange-enrolments",
  "/credit-transfers",
  "/mobility-checklists",
  `/international-profiles/${INTL_PROFILE.nb.sofia}`,
];
const ProfilePage = pageSchema(InternationalProfileSchema);
const VisaPage = pageSchema(VisaRecordSchema);
const AgreementPage = pageSchema(ExchangeAgreementSchema);
const EnrolmentPage = pageSchema(ExchangeEnrolmentSchema);
const TransferPage = pageSchema(CreditTransferSchema);
const ChecklistPage = pageSchema(MobilityChecklistSchema);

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

describe("M69 restricted reads", () => {
  it.each([nb, TENANT.riverside])("lists ordered tenant records for %s", async (tenant) => {
    const before = mockDb.auditEvents.length;
    mockDb.internationalProfiles.reverse();
    mockDb.visaRecords.reverse();
    mockDb.exchangeAgreements.reverse();
    mockDb.exchangeEnrolments.reverse();
    mockDb.creditTransfers.reverse();
    mockDb.mobilityChecklists.reverse();
    expect(await read(get(paths[0]!, tenant), ProfilePage)).toEqual(
      ofTenant(mockDb.internationalProfiles, tenant).sort((a, b) =>
        a.learnerId.localeCompare(b.learnerId),
      ),
    );
    expect(await read(get(paths[1]!, tenant), VisaPage)).toEqual(
      ofTenant(mockDb.visaRecords, tenant).sort((a, b) =>
        (a.expiresOn ?? "9999-99-99").localeCompare(b.expiresOn ?? "9999-99-99"),
      ),
    );
    expect(await read(get(paths[2]!, tenant), AgreementPage)).toEqual(
      ofTenant(mockDb.exchangeAgreements, tenant).sort((a, b) =>
        b.startsOn.localeCompare(a.startsOn),
      ),
    );
    expect(await read(get(paths[3]!, tenant), EnrolmentPage)).toEqual(
      ofTenant(mockDb.exchangeEnrolments, tenant).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    );
    expect(await read(get(paths[4]!, tenant), TransferPage)).toEqual(
      ofTenant(mockDb.creditTransfers, tenant).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    );
    expect(await read(get(paths[5]!, tenant), ChecklistPage)).toEqual(
      ofTenant(mockDb.mobilityChecklists, tenant).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    );
    expect(mockDb.auditEvents).toHaveLength(before + 2);
  });

  it("narrows every filter", async () => {
    expect(await read(get("/international-profiles?sponsor=self"), ProfilePage)).toEqual(
      mockDb.internationalProfiles.filter((r) => r.tenantId === nb && r.sponsor === "self"),
    );
    expect(await read(get(`/visa-records?learnerId=${LEARNER.nbAiden}`), VisaPage)).toHaveLength(2);
    expect(await read(get("/visa-records?status=expired"), VisaPage)).toEqual(
      mockDb.visaRecords.filter((r) => r.id === VISA.nb.aidenOld),
    );
    expect(await read(get("/exchange-agreements?status=active"), AgreementPage)).toHaveLength(1);
    expect(await read(get("/exchange-agreements?direction=outbound"), AgreementPage)).toHaveLength(
      1,
    );
    expect(
      await read(
        get(`/exchange-enrolments?agreementId=${EXCHANGE_AGREEMENT.nb.ferncrest}`),
        EnrolmentPage,
      ),
    ).toEqual([]);
    expect(await read(get("/exchange-enrolments?status=completed"), EnrolmentPage)).toHaveLength(1);
    expect(await read(get("/credit-transfers?status=approved"), TransferPage)).toHaveLength(1);
    expect(await read(get("/mobility-checklists?decision=pending"), ChecklistPage)).toHaveLength(1);
  });

  it("audits exactly one ids-only event per successful sensitive read", async () => {
    const cases = [
      [paths[0]!, "internationalProfile", null],
      [paths[6]!, "internationalProfile", INTL_PROFILE.nb.sofia],
      [paths[1]!, "visaRecord", null],
    ] as const;
    for (const [path, targetType, targetId] of cases) {
      const before = mockDb.auditEvents.length;
      const response = await get(path);
      expect(response.status).toBe(200);
      if (targetId !== null) {
        expect(InternationalProfileSchema.parse(await response.json()).id).toBe(targetId);
      }
      expect(mockDb.auditEvents).toHaveLength(before + 1);
      const event = mockDb.auditEvents.at(-1)!;
      expect(event).toMatchObject({
        tenantId: nb,
        actorId: roleUser("admin"),
        moduleId: "M69",
        action: "m69.international.read",
        targetType,
        targetId,
        changes: [],
      });
      const serialized = JSON.stringify(event);
      for (const row of mockDb.internationalProfiles) {
        expect(serialized).not.toContain(row.passportLast4);
        for (const file of row.passportFileIds) expect(serialized).not.toContain(file);
      }
      for (const row of mockDb.visaRecords) {
        if (row.referenceLast4) expect(serialized).not.toContain(row.referenceLast4);
        for (const file of row.fileIds) expect(serialized).not.toContain(file);
      }
      expect(serialized).not.toMatch(/Sofia|Aiden|Mia/);
    }
  });

  it("denies unprivileged roles and non-entitled tenants without audit", async () => {
    const before = mockDb.auditEvents.length;
    for (const role of ["teacher", "guardian", "learner"] as const) {
      const userId = roleUser(role);
      const user = mockDb.users.find((row) => row.id === userId)!;
      user.status = "active";
      mockDb.roleAssignments = mockDb.roleAssignments.filter(
        (row) => row.userId !== userId || row.roleId === roleId(nb, role),
      );
      for (const path of paths) {
        const response = await get(path, nb, userId);
        expect(response.status).toBe(403);
        expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("forbidden");
      }
    }
    for (const path of paths) {
      const response = await get(path, TENANT.littleSteps);
      expect(response.status).toBe(403);
      expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("module_disabled");
    }
    expect(mockDb.auditEvents).toHaveLength(before);
  });

  it.each([
    ["/international-profiles?sponsor=private-value", 400],
    ["/international-profiles?page=private-value", 400],
    ["/visa-records?learnerId=", 400],
    ["/visa-records?status=private-value", 400],
    ["/exchange-agreements?status=private-value", 400],
    ["/exchange-agreements?direction=private-value", 400],
    ["/exchange-enrolments?agreementId=", 400],
    ["/exchange-enrolments?status=private-value", 400],
    ["/credit-transfers?status=private-value", 400],
    ["/mobility-checklists?decision=private-value", 400],
    [`/international-profiles/${INTL_PROFILE.rv.mia}`, 404],
    ["/international-profiles/private-value", 404],
    [`/visa-records?learnerId=${LEARNER.rvMia}`, 404],
    [`/exchange-enrolments?agreementId=${EXCHANGE_AGREEMENT.rv.montclair}`, 404],
    ["/exchange-enrolments?agreementId=private-value", 404],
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
