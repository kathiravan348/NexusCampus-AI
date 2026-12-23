import { FileLinkSchema, Trust, pageSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, TRUST_INCIDENT, USER } from "../fixtures";
import { server } from "../node";

const REPORT = "/trust/residency-report";
const PUBLIC = [
  "/trust/status",
  "/trust/incidents",
  "/trust/certifications",
  "/trust/sub-processors",
];
const open = (path: string) => fetch(`http://localhost/api/v1${path}`);
const signedIn = (path: string, userId: string, tenantId: string) =>
  fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
async function body(response: Response): Promise<unknown> {
  expect(response.status).toBe(200);
  return response.json();
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M82 public reports", () => {
  const report = (id: string) => open(`/trust/certifications/${id}/report`);

  it("links only to a public report of a valid certificate, without naming the file", async () => {
    const row = mockDb.trustCertifications.find(({ reportAccess }) => reportAccess === "public")!;
    const link = FileLinkSchema.parse(await body(await report(row.id)));
    expect(link.url).not.toContain(row.reportFileId);
    expect(Date.parse(link.expiresAt) - Date.now()).toBeLessThanOrEqual(5 * 60_000);
    row.validUntil = "2026-07-01";
    expect((await report(row.id)).status).toBe(404);
  });

  it("answers the same for a confidential, a missing and an unknown report", async () => {
    const others = mockDb.trustCertifications.filter((row) => row.reportAccess !== "public");
    expect(others.some((row) => row.reportAccess === "nda")).toBe(true);
    for (const id of [...others.map((row) => row.id), "nothing"]) {
      expect((await report(id)).status, id).toBe(404);
    }
  });
});

describe("M82 public pages", () => {
  it("load without sign-in", async () => {
    expect(Trust.ServiceStatusSchema.parse(await body(await open(PUBLIC[0]!))).overall).toBe(
      "degraded",
    );
    const incidents = pageSchema(Trust.StatusIncidentSchema).parse(
      await body(await open(PUBLIC[1]!)),
    );
    const starts = incidents.items.map((row) => Date.parse(row.startedAt));
    expect(starts).toHaveLength(3);
    expect(starts).toEqual([...starts].sort((a, b) => b - a));
    expect(
      pageSchema(Trust.CertificationSchema).parse(await body(await open(PUBLIC[2]!))).total,
    ).toBe(5);
    expect(
      pageSchema(Trust.SubProcessorSchema).parse(await body(await open(PUBLIC[3]!))).total,
    ).toBe(4);
  });

  it("filter incidents by status and refuse an unknown one", async () => {
    const resolved = pageSchema(Trust.StatusIncidentSchema).parse(
      await body(await open("/trust/incidents?status=resolved")),
    );
    expect(resolved.items.map((row) => row.id)).toContain(TRUST_INCIDENT.api);
    expect(resolved.items.every((row) => row.status === "resolved")).toBe(true);
    expect((await open("/trust/incidents?status=gone")).status).toBe(400);
  });

  it("hold no tenant id or institution name", async () => {
    const secrets = [
      ...Object.values(TENANT),
      ...mockDb.institutions.flatMap((row) => [row.id, row.name]),
    ];
    for (const path of PUBLIC) {
      const text = await (await open(path)).text();
      expect(text, path).not.toContain("tenantId");
      for (const secret of secrets) expect(text, path).not.toContain(secret);
    }
  });
});

describe("M82 residency report", () => {
  it("is always the viewer's own tenant's", async () => {
    for (const [userId, tenantId] of [
      [USER.rvHelen, TENANT.riverside],
      [USER.nbRobert, TENANT.northbridge],
      [USER.lsPriya, TENANT.littleSteps],
    ] as const) {
      const other = tenantId === TENANT.riverside ? TENANT.northbridge : TENANT.riverside;
      const report = Trust.DataResidencyReportSchema.parse(
        await body(await signedIn(`${REPORT}?tenantId=${other}`, userId, tenantId)),
      );
      expect(report.tenantId).toBe(tenantId);
      expect(report.outsideHomeRegion).toBe(tenantId === TENANT.riverside);
    }
  });

  it("needs sign-in, the right and the module", async () => {
    const rv = TENANT.riverside;
    expect((await open(REPORT)).status).toBe(401);
    expect((await signedIn(REPORT, USER.nbRobert, rv)).status).toBe(401);
    for (const userId of [USER.rvTom, USER.rvGrace, USER.rvOliver]) {
      expect((await signedIn(REPORT, userId, rv)).status, userId).toBe(403);
    }
    mockDb.residencyReports = mockDb.residencyReports.filter((row) => row.tenantId !== rv);
    expect((await signedIn(REPORT, USER.rvHelen, rv)).status).toBe(404);
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M82"),
    );
    const response = await signedIn(REPORT, USER.rvHelen, rv);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "module_disabled" } });
  });
});
