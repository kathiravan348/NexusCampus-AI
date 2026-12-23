import { FileLinkSchema, Trust, pageSchema, type Page } from "@nexus/contracts";
import { ApiFailure, ofTenant, paginate } from "../context";
import { mockDb } from "../db";
import type { Scenario } from "../scenarios";
import { found, get, getPublic, ok, param, type Parser } from "./route";

/**
 * M82 trust centre read handlers (NEX-756, D216 rule 10, D240). The public routes need no sign-in and hold no tenant
 * data. The residency report is always the viewer's own tenant's: no route takes a tenant id.
 */

const STORAGE_ORIGIN = "https://storage.invalid";
const REPORT_TTL_MS = 5 * 60_000;

interface PublicContext {
  readonly url: URL;
  readonly scenario: Scenario | null;
}

const page = <T>({ url, scenario }: PublicContext, rows: readonly T[], schema: Parser<Page<T>>) =>
  ok(schema, paginate(scenario === "empty" ? [] : rows, url));

export const m82Handlers = [
  getPublic("/trust/status", () => ok(Trust.ServiceStatusSchema, mockDb.trustStatus)),
  getPublic("/trust/incidents", (ctx) => {
    const value = param(ctx.url, "status");
    const status = Trust.StatusIncidentStateSchema.options.find((option) => option === value);
    if (value !== null && status === undefined) {
      throw new ApiFailure("invalid_request", [{ path: "status", message: "Unknown value" }]);
    }
    const rows = mockDb.trustIncidents
      .filter((row) => status === undefined || row.status === status)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
    return page(ctx, rows, pageSchema(Trust.StatusIncidentSchema));
  }),
  getPublic("/trust/certifications", (ctx) =>
    page(ctx, mockDb.trustCertifications, pageSchema(Trust.CertificationSchema)),
  ),
  // Anyone may read a public report while its certificate is valid; every other one looks missing (D269).
  getPublic("/trust/certifications/:id/report", ({ params }) => {
    const row = found(mockDb.trustCertifications.find(({ id }) => id === params["id"]));
    const today = new Date().toISOString().slice(0, 10);
    if (
      row.reportAccess !== "public" ||
      row.status !== "certified" ||
      (row.validUntil ?? "") < today
    ) {
      throw new ApiFailure("not_found");
    }
    return ok(FileLinkSchema, {
      url: `${STORAGE_ORIGIN}/files/${crypto.randomUUID()}`,
      expiresAt: new Date(Date.now() + REPORT_TTL_MS).toISOString(),
    });
  }),
  getPublic("/trust/sub-processors", (ctx) =>
    page(ctx, mockDb.trustSubProcessors, pageSchema(Trust.SubProcessorSchema)),
  ),
  get("/trust/residency-report", { module: "M82", permission: "m82.residency.read" }, (ctx) =>
    ok(
      Trust.DataResidencyReportSchema,
      found(ofTenant(mockDb.residencyReports, ctx.viewer.tenantId)[0]),
    ),
  ),
];
