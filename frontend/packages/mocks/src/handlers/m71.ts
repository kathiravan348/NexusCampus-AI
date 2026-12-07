import {
  ResearchBudgetLineSchema,
  ResearchEthicsApprovalSchema,
  ResearchGrantSchema,
  ResearchProjectSchema,
  ResearchPublicationSchema,
  pageSchema,
  type ResearchProject,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

const READ = {
  module: "M71",
  permission: ["m71.research.read", "m71.research.manage"],
} as const;
const MANAGE = { module: "M71", permission: "m71.research.manage" } as const;
const ETHICS = {
  module: "M71",
  permission: ["m71.research.manage", "m71.ethics.decide"],
} as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m71.research.manage");
}

function visibleProjects(viewer: Viewer): ResearchProject[] {
  const rows = ofTenant(mockDb.researchProjects, viewer.tenantId);
  if (canManage(viewer)) return rows;
  return rows.filter((row) => row.status === "active" || row.status === "completed");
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

export const m71Handlers = [
  get("/research-projects", READ, (ctx) =>
    list(ctx, visibleProjects(ctx.viewer), pageSchema(ResearchProjectSchema)),
  ),
  get("/research-projects/:id", READ, (ctx) => {
    const row = found(visibleProjects(ctx.viewer).find((item) => item.id === ctx.params["id"]));
    return ok(ResearchProjectSchema, row);
  }),
  get("/research-grants", READ, (ctx) => {
    const visible = visibleProjects(ctx.viewer);
    const projectId = visibleIdFilter(visible, ctx.url, "projectId");
    const visibleProjectIds = new Set(visible.map((row) => row.id));
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.researchGrants, ctx.viewer.tenantId).filter(
      (row) =>
        visibleProjectIds.has(row.projectId) &&
        (projectId === null || row.projectId === projectId) &&
        (manage || row.status !== "drafting"),
    );
    return list(ctx, rows, pageSchema(ResearchGrantSchema));
  }),
  get("/research-budget-lines", MANAGE, (ctx) => {
    const grants = ofTenant(mockDb.researchGrants, ctx.viewer.tenantId);
    const grantId = visibleIdFilter(grants, ctx.url, "grantId");
    const grantIds = new Set(grants.map((row) => row.id));
    const rows = ofTenant(mockDb.researchBudgetLines, ctx.viewer.tenantId).filter(
      (row) => grantIds.has(row.grantId) && (grantId === null || row.grantId === grantId),
    );
    return list(ctx, rows, pageSchema(ResearchBudgetLineSchema));
  }),
  get("/research-publications", READ, (ctx) => {
    const visible = visibleProjects(ctx.viewer);
    const projectId = visibleIdFilter(visible, ctx.url, "projectId");
    const visibleProjectIds = new Set(visible.map((row) => row.id));
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.researchPublications, ctx.viewer.tenantId).filter(
      (row) =>
        (row.projectId === null || visibleProjectIds.has(row.projectId)) &&
        (projectId === null || row.projectId === projectId) &&
        (manage || row.status === "accepted" || row.status === "published"),
    );
    return list(ctx, rows, pageSchema(ResearchPublicationSchema));
  }),
  get("/research-ethics-approvals", ETHICS, (ctx) => {
    const projects = ofTenant(mockDb.researchProjects, ctx.viewer.tenantId);
    const projectId = visibleIdFilter(projects, ctx.url, "projectId");
    const projectIds = new Set(projects.map((row) => row.id));
    const rows = ofTenant(mockDb.researchEthicsApprovals, ctx.viewer.tenantId).filter(
      (row) => projectIds.has(row.projectId) && (projectId === null || row.projectId === projectId),
    );
    return list(ctx, rows, pageSchema(ResearchEthicsApprovalSchema));
  }),
];
