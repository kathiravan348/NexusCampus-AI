import {
  CoverAssignmentSchema,
  CoverFairnessRuleSchema,
  CoverLoadSchema,
  CoverProposalSchema,
  CoverRequestSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param, sorted, newest } from "./route";

const READ = { module: "M51", permission: "m51.cover.read" } as const;
const MANAGE = { module: "M51", permission: "m51.cover.manage" } as const;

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

export const m51Handlers = [
  get("/cover-requests", READ, (ctx) => {
    const date = param(ctx.url, "date");
    const tenantRows = ofTenant(mockDb.coverRequests, ctx.viewer.tenantId);
    const rows = date === null ? tenantRows : tenantRows.filter((row) => row.date === date);
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.date),
      ),
      pageSchema(CoverRequestSchema),
    );
  }),
  get("/cover-requests/:id", READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.coverRequests, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    return ok(CoverRequestSchema, row);
  }),
  get("/cover-assignments", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const coverRequestId = tenantFilter(mockDb.coverRequests, tenantId, ctx.url, "coverRequestId");
    const tenantRows = ofTenant(mockDb.coverAssignments, tenantId);
    const rows =
      coverRequestId === null
        ? tenantRows
        : tenantRows.filter((row) => row.coverRequestId === coverRequestId);
    const date = param(ctx.url, "date");
    const ofDay = new Set(
      ofTenant(mockDb.coverRequests, tenantId)
        .filter((row) => date === null || row.date === date)
        .map((row) => row.id),
    );
    return list(
      ctx,
      rows.filter((row) => ofDay.has(row.coverRequestId)),
      pageSchema(CoverAssignmentSchema),
    );
  }),
  get("/cover-proposals", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const coverRequestId = tenantFilter(mockDb.coverRequests, tenantId, ctx.url, "coverRequestId");
    const tenantRows = ofTenant(mockDb.coverProposals, tenantId);
    const rows =
      coverRequestId === null
        ? tenantRows
        : tenantRows.filter((row) => row.coverRequestId === coverRequestId);
    return list(ctx, rows, pageSchema(CoverProposalSchema));
  }),
  get("/cover-fairness-rules", MANAGE, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.coverFairnessRules, ctx.viewer.tenantId),
      pageSchema(CoverFairnessRuleSchema),
    ),
  ),
  get("/cover-loads", MANAGE, (ctx) => {
    const weekStart = param(ctx.url, "weekStart");
    const tenantRows = ofTenant(mockDb.coverLoads, ctx.viewer.tenantId);
    const rows =
      weekStart === null ? tenantRows : tenantRows.filter((row) => row.weekStart === weekStart);
    return list(ctx, rows, pageSchema(CoverLoadSchema));
  }),
];
