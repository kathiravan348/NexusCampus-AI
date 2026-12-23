import {
  EndowmentFundInputSchema,
  EndowmentFundPatchSchema,
  EndowmentFundSchema,
  CampaignInputSchema,
  CampaignPatchSchema,
  CampaignStatusInputSchema,
  CampaignSchema,
  OfflineDonationInputSchema,
  DonationSchema,
} from "@nexus/contracts";
import { z } from "zod";
import { ApiFailure, apiError } from "../context";
import { mockDb } from "../db";
import { create, input, tenantRow, update } from "./m53-writes";
import { writeM70, type Context } from "./m70-writes";
import { newId } from "./write";

const MANAGE = "m70.donation.manage";

function checkFund(ctx: Context, fundId: string | null, currency: string) {
  if (fundId === null) return;
  const fund = tenantRow(mockDb.endowmentFunds, ctx.tenantId, fundId);
  if (fund.currency !== currency)
    throw apiError(422, "invalid_request", [{ path: "currency", message: "Invalid field" }]);
}

function addFund(ctx: Context) {
  const body = input(EndowmentFundInputSchema, ctx.raw);
  const row = input(EndowmentFundSchema, {
    ...body,
    id: newId("endowment-fund"),
    tenantId: ctx.tenantId,
    createdAt: ctx.now,
  });
  return create(mockDb.endowmentFunds, row, "endowmentFund");
}

function patchFund(ctx: Context) {
  const old = tenantRow(mockDb.endowmentFunds, ctx.tenantId, ctx.id);
  const body = input(EndowmentFundPatchSchema, ctx.raw);
  const row = input(EndowmentFundSchema, { ...old, ...body });
  return update(mockDb.endowmentFunds, old, row, "endowmentFund", Object.keys(body));
}

function addCampaign(ctx: Context) {
  const body = input(CampaignInputSchema, ctx.raw);
  checkFund(ctx, body.fundId, body.currency);
  const row = input(CampaignSchema, {
    ...body,
    id: newId("campaign"),
    tenantId: ctx.tenantId,
    status: "draft",
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.campaigns, row, "campaign");
}

function patchCampaign(ctx: Context) {
  const old = tenantRow(mockDb.campaigns, ctx.tenantId, ctx.id);
  if (old.status !== "draft") throw new ApiFailure("conflict");
  const body = input(CampaignPatchSchema, ctx.raw);
  const row = input(CampaignSchema, { ...old, ...body, updatedAt: ctx.now });
  checkFund(ctx, row.fundId, row.currency);
  return update(mockDb.campaigns, old, row, "campaign", Object.keys(body));
}

function campaignStatus(ctx: Context) {
  const old = tenantRow(mockDb.campaigns, ctx.tenantId, ctx.id);
  const body = input(CampaignStatusInputSchema, ctx.raw);
  const next = { draft: "live", live: "closed", closed: null };
  if (body.status !== next[old.status]) throw new ApiFailure("conflict");
  const row = input(CampaignSchema, { ...old, ...body, updatedAt: ctx.now });
  return update(mockDb.campaigns, old, row, "campaign", ["status"]);
}

function recordDonation(ctx: Context) {
  const body = input(OfflineDonationInputSchema, ctx.raw);
  if (body.alumnusId !== null) tenantRow(mockDb.alumni, ctx.tenantId, body.alumnusId);
  checkFund(ctx, body.fundId, body.currency);
  if (body.campaignId !== null) {
    const campaign = tenantRow(mockDb.campaigns, ctx.tenantId, body.campaignId);
    if (campaign.status !== "live") throw new ApiFailure("conflict");
    if (campaign.currency !== body.currency)
      throw apiError(422, "invalid_request", [{ path: "currency", message: "Invalid field" }]);
  }
  const row = input(DonationSchema, {
    ...body,
    id: newId("donation"),
    tenantId: ctx.tenantId,
    providerReference: null,
    refundedAt: null,
    refundEntryId: null,
  });
  return create(mockDb.donations, row, "donation");
}

function refund(ctx: Context) {
  const old = tenantRow(mockDb.donations, ctx.tenantId, ctx.id);
  if (old.refundedAt !== null) throw new ApiFailure("conflict");
  input(z.strictObject({}), ctx.raw);
  const row = input(DonationSchema, { ...old, refundedAt: ctx.now });
  return update(mockDb.donations, old, row, "donation", ["refundedAt"]);
}

export const m70GivingWriteHandlers = [
  writeM70("post", "/endowment-funds", MANAGE, addFund),
  writeM70("patch", "/endowment-funds/:id", MANAGE, patchFund),
  writeM70("post", "/campaigns", MANAGE, addCampaign),
  writeM70("patch", "/campaigns/:id", MANAGE, patchCampaign),
  writeM70("post", "/campaigns/:id/status", MANAGE, campaignStatus),
  writeM70("post", "/donations", MANAGE, recordDonation),
  writeM70("post", "/donations/:id/refund", MANAGE, refund),
];
