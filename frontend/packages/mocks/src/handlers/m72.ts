import {
  AccreditationCriterionSchema,
  AccreditationEvidenceLinkSchema,
  AccreditationFrameworkSchema,
  AccreditationSelfStudyReportSchema,
  pageSchema,
  type AccreditationCriterion,
  type AccreditationFramework,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { get, list, param } from "./route";

const READ = {
  module: "M72",
  permission: ["m72.accreditation.read", "m72.accreditation.manage"],
} as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m72.accreditation.manage");
}

export function visibleFrameworks(viewer: Viewer): AccreditationFramework[] {
  const manage = canManage(viewer);
  return mockDb.accreditationFrameworks.filter(
    (row) =>
      (row.tenantId === null || row.tenantId === viewer.tenantId) &&
      (manage || row.status !== "draft"),
  );
}

function visibleCriteria(viewer: Viewer): AccreditationCriterion[] {
  const visibleFrameworkIds = new Set(visibleFrameworks(viewer).map((row) => row.id));
  return mockDb.accreditationCriteria.filter((row) => visibleFrameworkIds.has(row.frameworkId));
}

function visibleIdFilter(
  visible: readonly { readonly id: string }[],
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !visible.some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export const m72Handlers = [
  get("/accreditation-frameworks", READ, (ctx) =>
    list(ctx, visibleFrameworks(ctx.viewer), pageSchema(AccreditationFrameworkSchema)),
  ),
  get("/accreditation-criteria", READ, (ctx) => {
    const frameworks = visibleFrameworks(ctx.viewer);
    const frameworkId = visibleIdFilter(frameworks, ctx.url, "frameworkId");
    const visibleFrameworkIds = new Set(frameworks.map((row) => row.id));
    const rows = mockDb.accreditationCriteria.filter(
      (row) =>
        visibleFrameworkIds.has(row.frameworkId) &&
        (frameworkId === null || row.frameworkId === frameworkId),
    );
    return list(ctx, rows, pageSchema(AccreditationCriterionSchema));
  }),
  get("/accreditation-evidence-links", READ, (ctx) => {
    const criteria = visibleCriteria(ctx.viewer);
    const criterionId = visibleIdFilter(criteria, ctx.url, "criterionId");
    const visibleCriterionIds = new Set(criteria.map((row) => row.id));
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.accreditationEvidenceLinks, ctx.viewer.tenantId).filter(
      (row) =>
        visibleCriterionIds.has(row.criterionId) &&
        (criterionId === null || row.criterionId === criterionId) &&
        (manage || row.status === "accepted"),
    );
    return list(ctx, rows, pageSchema(AccreditationEvidenceLinkSchema));
  }),
  get("/accreditation-self-study-reports", READ, (ctx) => {
    const frameworks = visibleFrameworks(ctx.viewer);
    const frameworkId = visibleIdFilter(frameworks, ctx.url, "frameworkId");
    const visibleFrameworkIds = new Set(frameworks.map((row) => row.id));
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.accreditationSelfStudyReports, ctx.viewer.tenantId).filter(
      (row) =>
        visibleFrameworkIds.has(row.frameworkId) &&
        (frameworkId === null || row.frameworkId === frameworkId) &&
        (manage || row.status === "approved" || row.status === "submitted"),
    );
    return list(ctx, rows, pageSchema(AccreditationSelfStudyReportSchema));
  }),
];
