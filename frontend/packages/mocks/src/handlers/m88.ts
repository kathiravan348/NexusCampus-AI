import {
  ArchiveRecordSchema,
  ArchiveRecordVersionSchema,
  StatutoryReturnIssueSchema,
  StatutoryReturnPackSchema,
  StatutoryReturnRunSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

const RETURN_MANAGE = { module: "M88", permission: "m88.return.manage" } as const;
const ARCHIVE_READ = {
  module: "M88",
  permission: ["m88.archive.read", "m88.archive.manage"],
} as const;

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

function globalFilter(
  rows: readonly { readonly id: string }[],
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !rows.some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export const m88Handlers = [
  get("/statutory-return-packs", RETURN_MANAGE, (ctx) =>
    list(ctx, mockDb.statutoryReturnPacks, pageSchema(StatutoryReturnPackSchema)),
  ),
  get("/statutory-return-runs", RETURN_MANAGE, (ctx) => {
    const packId = globalFilter(mockDb.statutoryReturnPacks, ctx.url, "packId");
    const rows = ofTenant(mockDb.statutoryReturnRuns, ctx.viewer.tenantId).filter(
      (row) => packId === null || row.packId === packId,
    );
    return list(ctx, rows, pageSchema(StatutoryReturnRunSchema));
  }),
  get("/statutory-return-runs/:id", RETURN_MANAGE, (ctx) => {
    const row = found(
      ofTenant(mockDb.statutoryReturnRuns, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    return ok(StatutoryReturnRunSchema, row);
  }),
  get("/statutory-return-issues", RETURN_MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const runId = tenantFilter(mockDb.statutoryReturnRuns, tenantId, ctx.url, "runId");
    const rows = ofTenant(mockDb.statutoryReturnIssues, tenantId).filter(
      (row) => runId === null || row.runId === runId,
    );
    return list(ctx, rows, pageSchema(StatutoryReturnIssueSchema));
  }),
  get("/archive-records", ARCHIVE_READ, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.archiveRecords, ctx.viewer.tenantId),
      pageSchema(ArchiveRecordSchema),
    ),
  ),
  get("/archive-records/:id", ARCHIVE_READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.archiveRecords, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    return ok(ArchiveRecordSchema, row);
  }),
  get("/archive-record-versions", ARCHIVE_READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const recordId = tenantFilter(mockDb.archiveRecords, tenantId, ctx.url, "recordId");
    const rows = ofTenant(mockDb.archiveRecordVersions, tenantId).filter(
      (row) => recordId === null || row.recordId === recordId,
    );
    return list(ctx, rows, pageSchema(ArchiveRecordVersionSchema));
  }),
];
