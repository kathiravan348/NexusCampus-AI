import {
  AidApplicationSchema,
  AidAwardSchema,
  AidDisbursementSchema,
  AidEligibilityMatchSchema,
  AidMeansTestSchema,
  AidProgrammeSchema,
  AidRenewalCheckSchema,
  AidSponsorReportSchema,
  AidSponsorSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list, ok, param } from "./route";

const READ = { module: "M87", permission: "m87.aid.read" } as const;
const APPLY_OR_READ = {
  module: "M87",
  permission: ["m87.aid.read", "m87.application.submit"],
} as const;
const MANAGE = { module: "M87", permission: "m87.aid.manage" } as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m87.aid.manage");
}

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export const m87Handlers = [
  get("/aid-sponsors", READ, (ctx) =>
    list(ctx, ofTenant(mockDb.aidSponsors, ctx.viewer.tenantId), pageSchema(AidSponsorSchema)),
  ),
  get("/aid-programmes", APPLY_OR_READ, (ctx) =>
    list(ctx, ofTenant(mockDb.aidProgrammes, ctx.viewer.tenantId), pageSchema(AidProgrammeSchema)),
  ),
  get("/aid-applications", APPLY_OR_READ, (ctx) => {
    const tenantRows = ofTenant(mockDb.aidApplications, ctx.viewer.tenantId);
    if (canManage(ctx.viewer)) {
      return list(ctx, tenantRows, pageSchema(AidApplicationSchema));
    }
    const learnerIds = ownLearnerIds(ctx.viewer);
    const rows = tenantRows.filter((row) => learnerIds.has(row.learnerId));
    return list(ctx, rows, pageSchema(AidApplicationSchema));
  }),
  get("/aid-applications/:id", APPLY_OR_READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.aidApplications, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canManage(ctx.viewer) && !ownLearnerIds(ctx.viewer).has(row.learnerId)) {
      throw new ApiFailure("not_found");
    }
    return ok(AidApplicationSchema, row);
  }),
  get("/aid-means-tests", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const applicationId = tenantFilter(mockDb.aidApplications, tenantId, ctx.url, "applicationId");
    const rows = ofTenant(mockDb.aidMeansTests, tenantId).filter(
      (row) => applicationId === null || row.applicationId === applicationId,
    );
    return list(ctx, rows, pageSchema(AidMeansTestSchema));
  }),
  get("/aid-awards", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const programmeId = tenantFilter(mockDb.aidProgrammes, tenantId, ctx.url, "programmeId");
    const rows = ofTenant(mockDb.aidAwards, tenantId).filter(
      (row) => programmeId === null || row.programmeId === programmeId,
    );
    return list(ctx, rows, pageSchema(AidAwardSchema));
  }),
  get("/aid-renewal-checks", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const awardId = tenantFilter(mockDb.aidAwards, tenantId, ctx.url, "awardId");
    const rows = ofTenant(mockDb.aidRenewalChecks, tenantId).filter(
      (row) => awardId === null || row.awardId === awardId,
    );
    return list(ctx, rows, pageSchema(AidRenewalCheckSchema));
  }),
  get("/aid-disbursements", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const awardId = tenantFilter(mockDb.aidAwards, tenantId, ctx.url, "awardId");
    const rows = ofTenant(mockDb.aidDisbursements, tenantId).filter(
      (row) => awardId === null || row.awardId === awardId,
    );
    return list(ctx, rows, pageSchema(AidDisbursementSchema));
  }),
  get("/aid-sponsor-reports", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const sponsorId = tenantFilter(mockDb.aidSponsors, tenantId, ctx.url, "sponsorId");
    const rows = ofTenant(mockDb.aidSponsorReports, tenantId).filter(
      (row) => sponsorId === null || row.sponsorId === sponsorId,
    );
    return list(ctx, rows, pageSchema(AidSponsorReportSchema));
  }),
  get("/aid-eligibility-matches", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const applicationId = tenantFilter(mockDb.aidApplications, tenantId, ctx.url, "applicationId");
    const rows = ofTenant(mockDb.aidEligibilityMatches, tenantId).filter(
      (row) => applicationId === null || row.applicationId === applicationId,
    );
    return list(ctx, rows, pageSchema(AidEligibilityMatchSchema));
  }),
];
