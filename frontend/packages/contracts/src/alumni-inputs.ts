import { z } from "zod";
import {
  AlumnusSchema,
  AlumnusStatusSchema,
  AlumniEventSchema,
  AlumniEventStatusSchema,
  EndowmentFundSchema,
  CampaignSchema,
  CampaignStatusSchema,
  DonationSchema,
  AppealDraftSchema,
} from "./alumni";
import { IdSchema } from "./common";

const nonempty = (value: object) => Object.values(value).some((field) => field !== undefined);
const a = AlumnusSchema.shape;
const e = AlumniEventSchema.shape;
const c = CampaignSchema.shape;
const d = DonationSchema.shape;

export const AlumnusInputSchema = z.strictObject({
  personId: a.personId,
  learnerId: a.learnerId,
  name: a.name,
  graduationYear: a.graduationYear,
  programmeId: a.programmeId,
  email: a.email,
  phone: a.phone,
  city: a.city,
  country: a.country,
  employer: a.employer,
});
export type AlumnusInput = z.infer<typeof AlumnusInputSchema>;

export const AlumnusPatchSchema = AlumnusInputSchema.omit({ personId: true, learnerId: true })
  .partial()
  .refine(nonempty);
export type AlumnusPatch = z.infer<typeof AlumnusPatchSchema>;

export const AlumnusConsentInputSchema = z.strictObject({ consentToContact: z.boolean() });
export type AlumnusConsentInput = z.infer<typeof AlumnusConsentInputSchema>;

export const AlumnusStatusInputSchema = z.strictObject({ status: AlumnusStatusSchema });
export type AlumnusStatusInput = z.infer<typeof AlumnusStatusInputSchema>;

const eventFields = z.strictObject({
  title: e.title,
  mode: e.mode,
  startsAt: e.startsAt,
  endsAt: e.endsAt,
  venue: e.venue,
  capacity: e.capacity,
});
export const AlumniEventInputSchema = eventFields.superRefine((value, ctx) => {
  if (Date.parse(value.endsAt) <= Date.parse(value.startsAt))
    ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Invalid end time" });
  if (value.mode !== "online" && value.venue === null)
    ctx.addIssue({ code: "custom", path: ["venue"], message: "Venue required" });
});
export type AlumniEventInput = z.infer<typeof AlumniEventInputSchema>;

export const AlumniEventPatchSchema = eventFields.partial().refine(nonempty);
export type AlumniEventPatch = z.infer<typeof AlumniEventPatchSchema>;

export const AlumniEventStatusInputSchema = z.strictObject({ status: AlumniEventStatusSchema });
export type AlumniEventStatusInput = z.infer<typeof AlumniEventStatusInputSchema>;

export const EndowmentFundInputSchema = EndowmentFundSchema.omit({
  id: true,
  tenantId: true,
  createdAt: true,
});
export type EndowmentFundInput = z.infer<typeof EndowmentFundInputSchema>;

export const EndowmentFundPatchSchema = EndowmentFundInputSchema.pick({ name: true, purpose: true })
  .partial()
  .refine(nonempty);
export type EndowmentFundPatch = z.infer<typeof EndowmentFundPatchSchema>;

const campaignFields = z.strictObject({
  title: c.title,
  fundId: c.fundId,
  goal: c.goal,
  currency: c.currency,
  startsOn: c.startsOn,
  endsOn: c.endsOn,
});
export const CampaignInputSchema = campaignFields.refine(
  (value) => value.endsOn >= value.startsOn,
  { path: ["endsOn"] },
);
export type CampaignInput = z.infer<typeof CampaignInputSchema>;

export const CampaignPatchSchema = campaignFields
  .omit({ currency: true })
  .partial()
  .refine(nonempty);
export type CampaignPatch = z.infer<typeof CampaignPatchSchema>;

export const CampaignStatusInputSchema = z.strictObject({ status: CampaignStatusSchema });
export type CampaignStatusInput = z.infer<typeof CampaignStatusInputSchema>;

export const OfflineDonationInputSchema = z
  .strictObject({
    alumnusId: d.alumnusId,
    donorName: d.donorName,
    campaignId: d.campaignId,
    fundId: d.fundId,
    amount: d.amount,
    currency: d.currency,
    method: z.enum(["bank_transfer", "cheque", "cash"]),
    anonymous: d.anonymous,
    receiptNumber: d.receiptNumber,
    receivedAt: d.receivedAt,
  })
  .refine((value) => (value.alumnusId === null) === (value.donorName !== null), {
    path: ["donorName"],
  });
export type OfflineDonationInput = z.infer<typeof OfflineDonationInputSchema>;

export const DonorSegmentDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "dismissed"]),
});
export type DonorSegmentDecisionInput = z.infer<typeof DonorSegmentDecisionInputSchema>;

export const AppealDraftDecisionInputSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("accepted") }),
  z.strictObject({ decision: z.literal("rejected") }),
  z.strictObject({
    decision: z.literal("edited"),
    subject: AppealDraftSchema.shape.subject,
    body: AppealDraftSchema.shape.body,
  }),
]);
export type AppealDraftDecisionInput = z.infer<typeof AppealDraftDecisionInputSchema>;

/** Null sends to every alumnus who agreed to be contacted; otherwise only to one accepted segment. */
export const AppealSendInputSchema = z.strictObject({ segmentId: IdSchema.nullable() });
export type AppealSendInput = z.infer<typeof AppealSendInputSchema>;

/** Ledger entry of a refund: debit the account the gift was booked to, credit the account it was paid from. */
export const RefundEntryInputSchema = z.strictObject({
  incomeAccountId: IdSchema,
  paidFromAccountId: IdSchema,
});
export type RefundEntryInput = z.infer<typeof RefundEntryInputSchema>;
