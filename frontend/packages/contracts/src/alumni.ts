import { z } from "zod";
import {
  CountryCodeSchema,
  CurrencyCodeSchema,
  EmailSchema,
  IdSchema,
  IsoDateSchema,
  LocaleSchema,
  MinorUnitsSchema,
  NameSchema,
  PhoneE164Schema,
  UtcDateTimeSchema,
} from "./common";

/**
 * M70 alumni & fundraising contracts (NEX-510, D192 rules 3 and 8): alumni with consent to be contacted, alumni events,
 * endowment funds, campaigns, donations in integer minor units with a provider reference only, and two AI helpers —
 * donor segments and appeal drafts (A-3…A-5) — that suggest with reasons while a person decides.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;

/** Checks a decision's person and time are set iff decided, and not before `createdAt`. */
function checkDecided(
  ctx: z.RefinementCtx,
  decided: boolean,
  record: { decidedByStaffProfileId: string | null; decidedAt: string | null; createdAt: string },
) {
  if (
    decided !== (record.decidedByStaffProfileId !== null) ||
    decided !== (record.decidedAt !== null)
  ) {
    issue(ctx, "decidedAt", "decider and decidedAt are set iff decided");
  }
  if (record.decidedAt !== null && at(record.decidedAt) < at(record.createdAt)) {
    issue(ctx, "decidedAt", "decidedAt is before createdAt");
  }
}

export const AlumnusStatusSchema = z.enum(["active", "unsubscribed", "deceased"]);
export type AlumnusStatus = z.infer<typeof AlumnusStatusSchema>;

/** A former learner. Contact details are used only while `consentToContact` holds. */
export const AlumnusSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    personId: IdSchema.nullable(),
    learnerId: IdSchema.nullable(),
    name: NameSchema,
    graduationYear: z.int().min(1900).max(2100),
    programmeId: IdSchema.nullable(),
    email: EmailSchema.nullable(),
    phone: PhoneE164Schema.nullable(),
    consentToContact: z.boolean(),
    /** Set iff `consentToContact`. */
    consentAt: UtcDateTimeSchema.nullable(),
    city: trimmed(80).nullable(),
    country: CountryCodeSchema.nullable(),
    employer: trimmed(120).nullable(),
    status: AlumnusStatusSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((a, ctx) => {
    if (a.consentToContact !== (a.consentAt !== null)) {
      issue(ctx, "consentAt", "consentAt is set iff consentToContact");
    }
    if (a.status !== "active" && a.consentToContact) {
      issue(ctx, "consentToContact", "Only an active alumnus can be contacted");
    }
    if (at(a.updatedAt) < at(a.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
  });
export type Alumnus = z.infer<typeof AlumnusSchema>;

export const AlumniEventModeSchema = z.enum(["in_person", "online", "hybrid"]);
export type AlumniEventMode = z.infer<typeof AlumniEventModeSchema>;

export const AlumniEventStatusSchema = z.enum(["draft", "published", "cancelled", "completed"]);
export type AlumniEventStatus = z.infer<typeof AlumniEventStatusSchema>;

export const AlumniEventSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    title: NameSchema,
    mode: AlumniEventModeSchema,
    startsAt: UtcDateTimeSchema,
    endsAt: UtcDateTimeSchema,
    /** Required unless `online`. */
    venue: trimmed(200).nullable(),
    capacity: z.int().min(1).max(5000).nullable(),
    status: AlumniEventStatusSchema,
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((e, ctx) => {
    if (at(e.endsAt) <= at(e.startsAt)) issue(ctx, "endsAt", "endsAt must be after startsAt");
    if (e.mode !== "online" && e.venue === null) issue(ctx, "venue", "A venue is required");
  });
export type AlumniEvent = z.infer<typeof AlumniEventSchema>;

export const EndowmentFundSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  name: NameSchema,
  purpose: trimmed(300),
  /** Restricted funds may be spent only on their purpose. */
  restricted: z.boolean(),
  currency: CurrencyCodeSchema,
  corpus: MinorUnitsSchema.min(0),
  createdAt: UtcDateTimeSchema,
});
export type EndowmentFund = z.infer<typeof EndowmentFundSchema>;

export const CampaignStatusSchema = z.enum(["draft", "live", "closed"]);
export type CampaignStatus = z.infer<typeof CampaignStatusSchema>;

export const CampaignSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    title: NameSchema,
    fundId: IdSchema.nullable(),
    goal: MinorUnitsSchema.min(1),
    currency: CurrencyCodeSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
    status: CampaignStatusSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((c, ctx) => {
    if (c.endsOn < c.startsOn) issue(ctx, "endsOn", "endsOn is before startsOn");
    if (at(c.updatedAt) < at(c.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
  });
export type Campaign = z.infer<typeof CampaignSchema>;

export const DonationMethodSchema = z.enum(["online", "bank_transfer", "cheque", "cash"]);
export type DonationMethod = z.infer<typeof DonationMethodSchema>;

/**
 * A gift. No card or bank numbers (D192 rule 3): an online gift carries the provider's reference only. A refund sets
 * `refundedAt` here and is a reversal entry in the ledger.
 */
export const DonationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    alumnusId: IdSchema.nullable(),
    /** Set iff `alumnusId` is null (a donor who is not an alumnus). */
    donorName: NameSchema.nullable(),
    campaignId: IdSchema.nullable(),
    fundId: IdSchema.nullable(),
    amount: MinorUnitsSchema.min(1),
    currency: CurrencyCodeSchema,
    method: DonationMethodSchema,
    /** Set iff `online`. */
    providerReference: trimmed(100).nullable(),
    anonymous: z.boolean(),
    receiptNumber: trimmed(40).nullable(),
    receivedAt: UtcDateTimeSchema,
    refundedAt: UtcDateTimeSchema.nullable(),
    /** The M19 journal entry that reverses a refunded gift; null until accounting posts it (D281). */
    refundEntryId: IdSchema.nullable(),
  })
  .superRefine((d, ctx) => {
    if ((d.alumnusId === null) !== (d.donorName !== null)) {
      issue(ctx, "donorName", "donorName is set iff the donor is not an alumnus");
    }
    if ((d.method === "online") !== (d.providerReference !== null)) {
      issue(ctx, "providerReference", "providerReference is set iff online");
    }
    if (d.refundedAt !== null && at(d.refundedAt) < at(d.receivedAt)) {
      issue(ctx, "refundedAt", "refundedAt is before receivedAt");
    }
    if (d.refundEntryId !== null && d.refundedAt === null) {
      issue(ctx, "refundEntryId", "Only a refunded gift has a refund entry");
    }
  });
export type Donation = z.infer<typeof DonationSchema>;

export const DonorSegmentDecisionSchema = z.enum(["pending", "accepted", "dismissed"]);
export type DonorSegmentDecision = z.infer<typeof DonorSegmentDecisionSchema>;

/**
 * AI donor segment. Reasons come from giving history, graduation year and event attendance only — never address,
 * wealth guesses, gender, religion, caste or disability. Only alumni who consented may be in it (server check).
 */
export const DonorSegmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: trimmed(80),
    aiGenerated: z.literal(true),
    alumnusIds: z.array(IdSchema).min(1).max(5000),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: DonorSegmentDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((s, ctx) => {
    if (!isUnique(s.alumnusIds)) issue(ctx, "alumnusIds", "Alumni must be unique");
    checkDecided(ctx, s.decision !== "pending", s);
  });
export type DonorSegment = z.infer<typeof DonorSegmentSchema>;

export const AppealDraftDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type AppealDraftDecision = z.infer<typeof AppealDraftDecisionSchema>;

/** How an appeal went out: counts of people only, delivered and failed from the M07 delivery log (D281). */
export const AppealSendingSchema = z.strictObject({
  sentAt: UtcDateTimeSchema,
  sentByStaffProfileId: IdSchema,
  /** The accepted donor segment it went to; null = every alumnus who agreed to be contacted. */
  segmentId: IdSchema.nullable(),
  recipients: z.int().min(1),
  /** Consenting alumni without a person record: they got nothing. */
  notReachable: z.int().min(0),
  delivered: z.int().min(0),
  failed: z.int().min(0),
});
export type AppealSending = z.infer<typeof AppealSendingSchema>;

/** AI appeal draft for a campaign. A person decides and sends it, never the AI. */
export const AppealDraftSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    campaignId: IdSchema,
    locale: LocaleSchema,
    subject: trimmed(120),
    body: trimmed(5000),
    aiGenerated: z.literal(true),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: AppealDraftDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    /** Set once a person sent it; only an accepted or edited draft can be sent. */
    sending: AppealSendingSchema.nullable(),
  })
  .superRefine((d, ctx) => {
    checkDecided(ctx, d.decision !== "pending", d);
    if (d.sending === null) return;
    if (d.decision !== "accepted" && d.decision !== "edited") {
      issue(ctx, "sending", "Only an approved draft can be sent");
    }
    if (d.decidedAt !== null && at(d.sending.sentAt) < at(d.decidedAt)) {
      issue(ctx, "sending", "sentAt is before decidedAt");
    }
    if (d.sending.delivered + d.sending.failed > d.sending.recipients) {
      issue(ctx, "sending", "delivered and failed exceed recipients");
    }
  });
export type AppealDraft = z.infer<typeof AppealDraftSchema>;
