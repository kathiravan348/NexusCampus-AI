import {
  CreditTransferSchema,
  CreditTransferStatusSchema,
  ExchangeAgreementSchema,
  ExchangeAgreementStatusSchema,
  ExchangeDirectionSchema,
  ExchangeEnrolmentSchema,
  ExchangeEnrolmentStatusSchema,
  IdSchema,
  InternationalProfileSchema,
  InternationalSponsorSchema,
  MobilityChecklistDecisionSchema,
  MobilityChecklistSchema,
  VisaRecordSchema,
  VisaStatusSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, type RouteContext } from "./route";
import { appendAudit } from "./write";

const READ = { module: "M69", permission: "m69.international.read" } as const;

async function audited(
  ctx: RouteContext,
  targetType: string,
  targetId: string | null,
  response: Response,
): Promise<Response> {
  await appendAudit(ctx.viewer, {
    module: "M69",
    action: READ.permission,
    targetType,
    targetId,
    fields: [],
  });
  return response;
}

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

export const m69Handlers = [
  get("/international-profiles", READ, (ctx) => {
    const sponsor = filterValue(ctx.url, "sponsor", InternationalSponsorSchema);
    const rows = ofTenant(mockDb.internationalProfiles, ctx.viewer.tenantId)
      .filter((row) => sponsor === null || row.sponsor === sponsor)
      .sort((a, b) => a.learnerId.localeCompare(b.learnerId));
    return audited(
      ctx,
      "internationalProfile",
      null,
      list(ctx, rows, pageSchema(InternationalProfileSchema)),
    );
  }),
  get("/international-profiles/:id", READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.internationalProfiles, ctx.viewer.tenantId).find(
        (row) => row.id === ctx.params["id"],
      ),
    );
    return audited(ctx, "internationalProfile", row.id, ok(InternationalProfileSchema, row));
  }),
  get("/visa-records", READ, (ctx) => {
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const status = filterValue(ctx.url, "status", VisaStatusSchema);
    if (learnerId !== null) {
      found(ofTenant(mockDb.learners, ctx.viewer.tenantId).find((row) => row.id === learnerId));
    }
    const rows = ofTenant(mockDb.visaRecords, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (learnerId === null || row.learnerId === learnerId) &&
          (status === null || row.status === status),
      )
      .sort((a, b) => (a.expiresOn ?? "9999-99-99").localeCompare(b.expiresOn ?? "9999-99-99"));
    return audited(ctx, "visaRecord", null, list(ctx, rows, pageSchema(VisaRecordSchema)));
  }),
  get("/exchange-agreements", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", ExchangeAgreementStatusSchema);
    const direction = filterValue(ctx.url, "direction", ExchangeDirectionSchema);
    const rows = ofTenant(mockDb.exchangeAgreements, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (direction === null || row.direction === direction),
      )
      .sort((a, b) => b.startsOn.localeCompare(a.startsOn));
    return list(ctx, rows, pageSchema(ExchangeAgreementSchema));
  }),
  get("/exchange-enrolments", READ, (ctx) => {
    const agreementId = filterValue(ctx.url, "agreementId", IdSchema);
    const status = filterValue(ctx.url, "status", ExchangeEnrolmentStatusSchema);
    if (agreementId !== null) {
      found(
        ofTenant(mockDb.exchangeAgreements, ctx.viewer.tenantId).find(
          (row) => row.id === agreementId,
        ),
      );
    }
    const rows = ofTenant(mockDb.exchangeEnrolments, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (agreementId === null || row.agreementId === agreementId) &&
          (status === null || row.status === status),
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(ExchangeEnrolmentSchema));
  }),
  get("/credit-transfers", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", CreditTransferStatusSchema);
    const rows = ofTenant(mockDb.creditTransfers, ctx.viewer.tenantId)
      .filter((row) => status === null || row.status === status)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(CreditTransferSchema));
  }),
  get("/mobility-checklists", READ, (ctx) => {
    const decision = filterValue(ctx.url, "decision", MobilityChecklistDecisionSchema);
    const rows = ofTenant(mockDb.mobilityChecklists, ctx.viewer.tenantId)
      .filter((row) => decision === null || row.decision === decision)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return list(ctx, rows, pageSchema(MobilityChecklistSchema));
  }),
];
