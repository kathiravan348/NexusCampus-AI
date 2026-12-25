import {
  AppealDraftDecisionInputSchema,
  AppealDraftSchema,
  AppealSendInputSchema,
  DonationSchema,
  DonorSegmentDecisionInputSchema,
  DonorSegmentSchema,
  JournalEntrySchema,
  RefundEntryInputSchema,
  type LedgerAccount,
} from "@nexus/contracts";
import { ApiFailure, apiError, ofTenant } from "../context";
import { mockDb } from "../db";
import { mayBook } from "./m19Books";
import { input, tenantRow, update } from "./m53-writes";
import { writeM70, type Context } from "./m70-writes";
import { newId } from "./write";

const MANAGE = "m70.donation.manage";

/** Alumni who may be written to (D192 rule 3): read at the moment of use, never stored. */
function consenting(tenantId: string) {
  return ofTenant(mockDb.alumni, tenantId).filter(
    (alumnus) => alumnus.status === "active" && alumnus.consentToContact,
  );
}

function decideSegment(ctx: Context) {
  const old = tenantRow(mockDb.donorSegments, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(DonorSegmentDecisionInputSchema, ctx.raw);
  const members = new Set(consenting(ctx.tenantId).map((alumnus) => alumnus.id));
  if (body.decision === "accepted" && !old.alumnusIds.every((id) => members.has(id)))
    throw new ApiFailure("conflict");
  const row = input(DonorSegmentSchema, {
    ...old,
    ...body,
    decidedAt: ctx.now,
    decidedByStaffProfileId: ctx.staffId,
  });
  return update(mockDb.donorSegments, old, row, "donorSegment", [
    "decision",
    "decidedAt",
    "decidedByStaffProfileId",
  ]);
}

function decideDraft(ctx: Context) {
  const old = tenantRow(mockDb.appealDrafts, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(AppealDraftDecisionInputSchema, ctx.raw);
  const row = input(AppealDraftSchema, {
    ...old,
    ...body,
    decidedAt: ctx.now,
    decidedByStaffProfileId: ctx.staffId,
  });
  return update(mockDb.appealDrafts, old, row, "appealDraft", [
    ...Object.keys(body),
    "decidedAt",
    "decidedByStaffProfileId",
  ]);
}

/** Sends an approved draft once, only to people who agree to be contacted now (D281). */
function sendAppeal(ctx: Context) {
  const old = tenantRow(mockDb.appealDrafts, ctx.tenantId, ctx.id);
  const { segmentId } = input(AppealSendInputSchema, ctx.raw);
  const campaign = tenantRow(mockDb.campaigns, ctx.tenantId, old.campaignId);
  const approved = old.decision === "accepted" || old.decision === "edited";
  if (!approved || old.sending !== null || campaign.status !== "live")
    throw new ApiFailure("conflict");
  let audience = consenting(ctx.tenantId);
  if (segmentId !== null) {
    const segment = tenantRow(mockDb.donorSegments, ctx.tenantId, segmentId);
    if (segment.decision !== "accepted") throw new ApiFailure("conflict");
    audience = audience.filter((alumnus) => segment.alumnusIds.includes(alumnus.id));
  }
  const people = new Set(audience.flatMap(({ personId }) => (personId === null ? [] : [personId])));
  if (people.size === 0) throw new ApiFailure("conflict");
  const row = input(AppealDraftSchema, {
    ...old,
    sending: {
      sentAt: ctx.now,
      sentByStaffProfileId: ctx.staffId,
      segmentId,
      recipients: people.size,
      notReachable: audience.filter(({ personId }) => personId === null).length,
      // The demo has no delivery log: everyone counts as reached.
      delivered: people.size,
      failed: 0,
    },
  });
  return update(mockDb.appealDrafts, old, row, "appealDraft", [
    "sentAt",
    "sentByStaffProfileId",
    "segmentId",
    "recipients",
    "notReachable",
  ]);
}

function account(
  ctx: Context,
  field: string,
  id: string,
  kinds: readonly LedgerAccount["kind"][],
  institutionId?: string,
) {
  const row = ofTenant(mockDb.ledgerAccounts, ctx.tenantId).find(
    (found) =>
      found.id === id &&
      found.active &&
      kinds.includes(found.kind) &&
      (institutionId === undefined || found.institutionId === institutionId),
  );
  if (!row) throw apiError(422, "invalid_request", [{ path: field, message: "Invalid field" }]);
  return row;
}

/** Posts the ledger entry of a refund once; needs the accounting right too (D281). */
function refundEntry(ctx: Context) {
  if (!ctx.permissions.has("m19.accounts.manage")) throw new ApiFailure("forbidden");
  const old = tenantRow(mockDb.donations, ctx.tenantId, ctx.id);
  const body = input(RefundEntryInputSchema, ctx.raw);
  if (old.refundedAt === null || old.refundEntryId !== null) throw new ApiFailure("conflict");
  const booked = account(ctx, "incomeAccountId", body.incomeAccountId, [
    "income",
    "equity",
    "liability",
  ]);
  const paid = account(
    ctx,
    "paidFromAccountId",
    body.paidFromAccountId,
    ["asset"],
    booked.institutionId,
  );
  const { timeZone } = tenantRow(mockDb.institutions, ctx.tenantId, booked.institutionId).locale;
  // "en-CA" writes a day as YYYY-MM-DD.
  const days = new Intl.DateTimeFormat("en-CA", { timeZone });
  // The refund of a year that is closed (NEX-808) belongs to the year that is open now.
  const postedOn = [days.format(new Date(old.refundedAt)), days.format(new Date(ctx.now))].find(
    (day) => mayBook(booked.institutionId, day),
  );
  if (!postedOn) throw new ApiFailure("conflict");
  const entry = input(JournalEntrySchema, {
    id: newId("je"),
    tenantId: ctx.tenantId,
    institutionId: booked.institutionId,
    postedOn,
    reference: `REFUND-${old.receiptNumber ?? old.id}`.slice(0, 60),
    currency: old.currency,
    lines: [
      { accountId: booked.id, debit: old.amount, credit: 0 },
      { accountId: paid.id, debit: 0, credit: old.amount },
    ],
    source: "manual",
    createdAt: ctx.now,
  });
  const row = input(DonationSchema, { ...old, refundEntryId: entry.id });
  const change = update(mockDb.donations, old, row, "donation", ["refundEntryId"]);
  return {
    ...change,
    apply: () => {
      mockDb.journalEntries.unshift(entry);
      change.apply();
    },
  };
}

export const m70OutreachWriteHandlers = [
  writeM70("post", "/donor-segments/:id/decide", MANAGE, decideSegment),
  writeM70("post", "/appeal-drafts/:id/decide", MANAGE, decideDraft),
  writeM70("post", "/appeal-drafts/:id/send", MANAGE, sendAppeal),
  writeM70("post", "/donations/:id/refund-entry", MANAGE, refundEntry),
];
