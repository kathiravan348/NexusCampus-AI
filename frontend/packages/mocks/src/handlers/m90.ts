import {
  GovernanceBodySchema,
  GovernanceMeetingSchema,
  GovernanceMinutesAiSummarySchema,
  GovernanceMinutesSchema,
  GovernanceResolutionSchema,
  PolicyAcknowledgementSchema,
  PolicySchema,
  PolicyVersionSchema,
  pageSchema,
  type GovernanceMinutes,
  type Policy,
  type PolicyAcknowledgement,
  type PolicyVersion,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

const GOV_READ = {
  module: "M90",
  permission: ["m90.governance.read", "m90.governance.manage"],
} as const;
const GOV_MANAGE = { module: "M90", permission: "m90.governance.manage" } as const;
const POLICY_READ = {
  module: "M90",
  permission: ["m90.policy.read", "m90.policy.manage"],
} as const;
const POLICY_ACK = {
  module: "M90",
  permission: ["m90.policy.read", "m90.policy.acknowledge", "m90.policy.manage"],
} as const;

function canManageGovernance(viewer: Viewer): boolean {
  return viewer.permissions.has("m90.governance.manage");
}

function canManagePolicy(viewer: Viewer): boolean {
  return viewer.permissions.has("m90.policy.manage");
}

function idFilter(rows: readonly { readonly id: string }[], url: URL, key: string): string | null {
  const id = param(url, key);
  if (id !== null && !rows.some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

function visibleMinutes(viewer: Viewer): GovernanceMinutes[] {
  const rows = ofTenant(mockDb.governanceMinutes, viewer.tenantId);
  if (canManageGovernance(viewer)) return rows;
  return rows.filter((row) => row.status === "approved");
}

function visiblePolicies(viewer: Viewer): Policy[] {
  const rows = ofTenant(mockDb.policies, viewer.tenantId);
  if (canManagePolicy(viewer)) return rows;
  return rows.filter((row) => row.active);
}

function visiblePolicyVersions(viewer: Viewer): PolicyVersion[] {
  const visiblePolicyIds = new Set(visiblePolicies(viewer).map((policy) => policy.id));
  const manage = canManagePolicy(viewer);
  return ofTenant(mockDb.policyVersions, viewer.tenantId).filter(
    (row) => visiblePolicyIds.has(row.policyId) && (manage || row.status !== "draft"),
  );
}

function isOwnAcknowledgement(row: PolicyAcknowledgement, viewer: Viewer): boolean {
  const { kind, id } = row.subject;
  if (kind === "learner") {
    return ofTenant(mockDb.learners, viewer.tenantId).some(
      (learner) => learner.id === id && learner.personId === viewer.personId,
    );
  }
  return ofTenant(mockDb.roleProfiles, viewer.tenantId).some(
    (profile) => profile.kind === kind && profile.id === id && profile.personId === viewer.personId,
  );
}

export const m90Handlers = [
  get("/governance-bodies", GOV_READ, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.governanceBodies, ctx.viewer.tenantId),
      pageSchema(GovernanceBodySchema),
    ),
  ),
  get("/governance-meetings", GOV_READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const bodyId = idFilter(ofTenant(mockDb.governanceBodies, tenantId), ctx.url, "bodyId");
    const rows = ofTenant(mockDb.governanceMeetings, tenantId).filter(
      (row) => bodyId === null || row.bodyId === bodyId,
    );
    return list(ctx, rows, pageSchema(GovernanceMeetingSchema));
  }),
  get("/governance-meetings/:id", GOV_READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.governanceMeetings, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    return ok(GovernanceMeetingSchema, row);
  }),
  get("/governance-resolutions", GOV_READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const meetingId = idFilter(ofTenant(mockDb.governanceMeetings, tenantId), ctx.url, "meetingId");
    const rows = ofTenant(mockDb.governanceResolutions, tenantId).filter(
      (row) => meetingId === null || row.meetingId === meetingId,
    );
    return list(ctx, rows, pageSchema(GovernanceResolutionSchema));
  }),
  get("/governance-minutes", GOV_READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const meetingId = idFilter(ofTenant(mockDb.governanceMeetings, tenantId), ctx.url, "meetingId");
    const rows = visibleMinutes(ctx.viewer).filter(
      (row) => meetingId === null || row.meetingId === meetingId,
    );
    return list(ctx, rows, pageSchema(GovernanceMinutesSchema));
  }),
  get("/governance-minutes/:id", GOV_READ, (ctx) => {
    const row = found(visibleMinutes(ctx.viewer).find((item) => item.id === ctx.params["id"]));
    return ok(GovernanceMinutesSchema, row);
  }),
  get("/governance-minutes-ai-summaries", GOV_MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const minutesId = idFilter(ofTenant(mockDb.governanceMinutes, tenantId), ctx.url, "minutesId");
    const rows = ofTenant(mockDb.governanceMinutesAiSummaries, tenantId).filter(
      (row) => minutesId === null || row.minutesId === minutesId,
    );
    return list(ctx, rows, pageSchema(GovernanceMinutesAiSummarySchema));
  }),
  get("/policies", POLICY_READ, (ctx) =>
    list(ctx, visiblePolicies(ctx.viewer), pageSchema(PolicySchema)),
  ),
  get("/policies/:id", POLICY_READ, (ctx) => {
    const row = found(visiblePolicies(ctx.viewer).find((item) => item.id === ctx.params["id"]));
    return ok(PolicySchema, row);
  }),
  get("/policy-versions", POLICY_READ, (ctx) => {
    const policies = visiblePolicies(ctx.viewer);
    const policyId = idFilter(policies, ctx.url, "policyId");
    const rows = visiblePolicyVersions(ctx.viewer).filter(
      (row) => policyId === null || row.policyId === policyId,
    );
    return list(ctx, rows, pageSchema(PolicyVersionSchema));
  }),
  get("/policy-acknowledgements", POLICY_ACK, (ctx) => {
    const visibleVersions = visiblePolicyVersions(ctx.viewer);
    const policyVersionId = idFilter(visibleVersions, ctx.url, "policyVersionId");
    const visibleVersionIds = new Set(visibleVersions.map((version) => version.id));
    const manage = canManagePolicy(ctx.viewer);
    const rows = ofTenant(mockDb.policyAcknowledgements, ctx.viewer.tenantId).filter(
      (row) =>
        visibleVersionIds.has(row.policyVersionId) &&
        (policyVersionId === null || row.policyVersionId === policyVersionId) &&
        (manage || isOwnAcknowledgement(row, ctx.viewer)),
    );
    return list(ctx, rows, pageSchema(PolicyAcknowledgementSchema));
  }),
];
