import {
  AlumniEventModeSchema,
  AlumniEventSchema,
  AlumniEventStatusSchema,
  AlumnusSchema,
  AlumnusStatusSchema,
  AppealDraftDecisionSchema,
  AppealDraftSchema,
  CampaignSchema,
  CampaignStatusSchema,
  DonationMethodSchema,
  DonationSchema,
  DonorSegmentDecisionSchema,
  DonorSegmentSchema,
  EndowmentFundSchema,
  IdSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { found, get, list, type RouteContext } from "./route";
import { appendAudit } from "./write";

const READ = { module: "M70", permission: "m70.alumni.read" } as const;
const DONATION = { module: "M70", permission: "m70.donation.manage" } as const;

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ApiFailure("invalid_request", [{ path: key, message: "Invalid filter value" }]);
  }
  return parsed.data;
}

function ownId(ctx: RouteContext, key: string, rows: readonly { id: string; tenantId: string }[]) {
  const id = filterValue(ctx.url, key, IdSchema);
  if (id !== null) found(ofTenant(rows, ctx.viewer.tenantId).find((row) => row.id === id));
  return id;
}

function graduationYear(url: URL): number | null {
  const value = url.searchParams.get("graduationYear")?.trim() ?? null;
  if (value === null) return null;
  if (!/^\d{4}$/.test(value) || Number(value) < 1900 || Number(value) > 2100) {
    throw new ApiFailure("invalid_request", [
      { path: "graduationYear", message: "Invalid filter value" },
    ]);
  }
  return Number(value);
}

function consentFlag(url: URL): boolean | null {
  const value = url.searchParams.get("consentToContact")?.trim() ?? null;
  if (value === null) return null;
  if (value === "true" || value === "false") return value === "true";
  throw new ApiFailure("invalid_request", [
    { path: "consentToContact", message: "Invalid filter value" },
  ]);
}

export const m70Handlers = [
  get("/alumni", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", AlumnusStatusSchema);
    const year = graduationYear(ctx.url);
    const consent = consentFlag(ctx.url);
    const rows = ofTenant(mockDb.alumni, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (year === null || row.graduationYear === year) &&
          (consent === null || row.consentToContact === consent),
      )
      .map((row) => (row.consentToContact ? row : { ...row, email: null, phone: null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(AlumnusSchema));
  }),
  get("/alumni-events", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", AlumniEventStatusSchema);
    const mode = filterValue(ctx.url, "mode", AlumniEventModeSchema);
    const rows = ofTenant(mockDb.alumniEvents, ctx.viewer.tenantId)
      .filter(
        (row) => (status === null || row.status === status) && (mode === null || row.mode === mode),
      )
      .sort((a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt));
    return list(ctx, rows, pageSchema(AlumniEventSchema));
  }),
  get("/endowment-funds", READ, (ctx) => {
    const rows = ofTenant(mockDb.endowmentFunds, ctx.viewer.tenantId).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return list(ctx, rows, pageSchema(EndowmentFundSchema));
  }),
  get("/campaigns", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", CampaignStatusSchema);
    const fundId = ownId(ctx, "fundId", mockDb.endowmentFunds);
    const rows = ofTenant(mockDb.campaigns, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) && (fundId === null || row.fundId === fundId),
      )
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
    return list(ctx, rows, pageSchema(CampaignSchema));
  }),
  get("/donations", DONATION, async (ctx) => {
    const method = filterValue(ctx.url, "method", DonationMethodSchema);
    const campaignId = ownId(ctx, "campaignId", mockDb.campaigns);
    const fundId = ownId(ctx, "fundId", mockDb.endowmentFunds);
    const rows = ofTenant(mockDb.donations, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (method === null || row.method === method) &&
          (campaignId === null || row.campaignId === campaignId) &&
          (fundId === null || row.fundId === fundId),
      )
      .sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt));
    const response = list(ctx, rows, pageSchema(DonationSchema));
    await appendAudit(ctx.viewer, {
      module: "M70",
      action: "m70.donation.read",
      targetType: "donation",
      targetId: null,
      fields: [],
    });
    return response;
  }),
  get("/donor-segments", READ, (ctx) => {
    const decision = filterValue(ctx.url, "decision", DonorSegmentDecisionSchema);
    const consenting = new Set(
      ofTenant(mockDb.alumni, ctx.viewer.tenantId)
        .filter((row) => row.status === "active" && row.consentToContact)
        .map((row) => row.id),
    );
    const rows = ofTenant(mockDb.donorSegments, ctx.viewer.tenantId)
      .filter((row) => decision === null || row.decision === decision)
      .map((row) => ({ ...row, alumnusIds: row.alumnusIds.filter((id) => consenting.has(id)) }))
      // The contract requires at least one member; omit segments emptied by consent changes.
      .filter((row) => row.alumnusIds.length > 0)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(DonorSegmentSchema));
  }),
  get("/appeal-drafts", READ, (ctx) => {
    const decision = filterValue(ctx.url, "decision", AppealDraftDecisionSchema);
    const campaignId = ownId(ctx, "campaignId", mockDb.campaigns);
    const rows = ofTenant(mockDb.appealDrafts, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (decision === null || row.decision === decision) &&
          (campaignId === null || row.campaignId === campaignId),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(AppealDraftSchema));
  }),
];
