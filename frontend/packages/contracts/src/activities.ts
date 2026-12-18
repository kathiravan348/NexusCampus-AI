import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

/**
 * M64 events, clubs & activities contracts (NEX-504, D192 rule 3): events with capacity and optional paid tickets (M56
 * wallet or a provider reference), clubs and memberships, registrations with a waitlist and offline door check-in (L2),
 * houses and append-only house points, and AI event plan drafts a person accepts (A-3…A-5).
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const checkTimestamps = (ctx: z.RefinementCtx, v: { createdAt: string; updatedAt: string }) => {
  if (at(v.updatedAt) < at(v.createdAt)) issue(ctx, "updatedAt", "updatedAt is before createdAt");
};

export const CampusEventKindSchema = z.enum([
  "academic",
  "cultural",
  "sports",
  "community",
  "open_day",
  "other",
]);
export type CampusEventKind = z.infer<typeof CampusEventKindSchema>;

export const EventAudienceSchema = z.enum(["learners", "staff", "guardians", "alumni", "public"]);
export type EventAudience = z.infer<typeof EventAudienceSchema>;

export const CampusEventStatusSchema = z.enum(["draft", "published", "cancelled", "completed"]);
export type CampusEventStatus = z.infer<typeof CampusEventStatusSchema>;

export const CampusEventSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    /** Null means every campus. */
    campusId: IdSchema.nullable(),
    title: NameSchema,
    kind: CampusEventKindSchema,
    startsAt: UtcDateTimeSchema,
    endsAt: UtcDateTimeSchema,
    venue: trimmed(100),
    audiences: z
      .array(EventAudienceSchema)
      .min(1)
      .max(5)
      .refine(isUnique, { message: "Audiences must be unique" }),
    /** Null means unlimited. */
    capacity: z.int().min(1).max(100_000).nullable(),
    /** Null means free; set together with `currency`. */
    ticketPrice: MinorUnitsSchema.min(0).nullable(),
    currency: CurrencyCodeSchema.nullable(),
    status: CampusEventStatusSchema,
    createdByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((event, ctx) => {
    if (at(event.endsAt) <= at(event.startsAt))
      issue(ctx, "endsAt", "endsAt must be after startsAt");
    if ((event.ticketPrice === null) !== (event.currency === null)) {
      issue(ctx, "currency", "ticketPrice and currency are set together");
    }
    checkTimestamps(ctx, event);
  });
export type CampusEvent = z.infer<typeof CampusEventSchema>;

export const ClubSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  name: NameSchema,
  category: trimmed(40),
  leaderStaffProfileIds: z
    .array(IdSchema)
    .min(1)
    .max(5)
    .refine(isUnique, { message: "Leaders must be unique" }),
  meetingPattern: trimmed(100).nullable(),
  maxMembers: z.int().min(1).max(500).nullable(),
  active: z.boolean(),
});
export type Club = z.infer<typeof ClubSchema>;

export const ClubRoleSchema = z.enum(["member", "captain", "secretary"]);
export type ClubRole = z.infer<typeof ClubRoleSchema>;

export const ClubMembershipSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    clubId: IdSchema,
    learnerId: IdSchema,
    role: ClubRoleSchema,
    joinedOn: IsoDateSchema,
    leftOn: IsoDateSchema.nullable(),
  })
  .refine((m) => m.leftOn === null || m.leftOn >= m.joinedOn, {
    message: "leftOn is before joinedOn",
    path: ["leftOn"],
  });
export type ClubMembership = z.infer<typeof ClubMembershipSchema>;

export const AttendeeKindSchema = z.enum(["learner", "staff", "guardian", "guest"]);
export type AttendeeKind = z.infer<typeof AttendeeKindSchema>;

export const RegistrationStatusSchema = z.enum([
  "registered",
  "waitlisted",
  "cancelled",
  "attended",
  "no_show",
]);
export type RegistrationStatus = z.infer<typeof RegistrationStatusSchema>;

export const TicketPaymentSchema = z.enum(["free", "wallet", "online"]);
export type TicketPayment = z.infer<typeof TicketPaymentSchema>;

export const EventRegistrationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    eventId: IdSchema,
    attendeeKind: AttendeeKindSchema,
    /** Role profile or person id; set iff not a guest. */
    attendeeRefId: IdSchema.nullable(),
    /** Set iff a guest. */
    guestName: NameSchema.nullable(),
    status: RegistrationStatusSchema,
    ticketCount: z.int().min(1).max(10),
    payment: TicketPaymentSchema,
    /** Set iff paid from the M56 wallet. */
    walletEntryId: IdSchema.nullable(),
    /** Set iff paid online. */
    providerReference: trimmed(100).nullable(),
    /** Set iff `attended`. */
    checkedInAt: UtcDateTimeSchema.nullable(),
    /** Set for an offline door check-in (L2). */
    clientId: z.uuid().nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((r, ctx) => {
    const guest = r.attendeeKind === "guest";
    if (guest === (r.attendeeRefId !== null))
      issue(ctx, "attendeeRefId", "attendeeRefId is set iff not a guest");
    if (guest !== (r.guestName !== null)) issue(ctx, "guestName", "guestName is set iff a guest");
    if ((r.payment === "wallet") !== (r.walletEntryId !== null)) {
      issue(ctx, "walletEntryId", "walletEntryId is set iff paid from the wallet");
    }
    if ((r.payment === "online") !== (r.providerReference !== null)) {
      issue(ctx, "providerReference", "providerReference is set iff paid online");
    }
    if ((r.status === "attended") !== (r.checkedInAt !== null)) {
      issue(ctx, "checkedInAt", "checkedInAt is set iff attended");
    }
    checkTimestamps(ctx, r);
  });
export type EventRegistration = z.infer<typeof EventRegistrationSchema>;

export const HouseSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  name: trimmed(40),
  colour: z.string().regex(/^#[0-9A-F]{6}$/, { message: "Uppercase hex colour, #RRGGBB" }),
  active: z.boolean(),
});
export type House = z.infer<typeof HouseSchema>;

/** House points (append-only; a correction is an opposite entry). */
export const HousePointSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    houseId: IdSchema,
    points: z.int().min(-500).max(500),
    reason: trimmed(200),
    learnerId: IdSchema.nullable(),
    eventId: IdSchema.nullable(),
    awardedByStaffProfileId: IdSchema,
    at: UtcDateTimeSchema,
  })
  .refine((p) => p.points !== 0, { message: "points must not be 0", path: ["points"] });
export type HousePoint = z.infer<typeof HousePointSchema>;

export const EventPlanDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type EventPlanDecision = z.infer<typeof EventPlanDecisionSchema>;

/** AI event plan draft; a person accepts or edits it before anyone acts on it (A-3…A-5). */
export const EventPlanDraftSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    /** Null when planning before the event exists. */
    eventId: IdSchema.nullable(),
    aiGenerated: z.literal(true),
    sections: z
      .array(z.strictObject({ title: trimmed(80), body: trimmed(2000) }))
      .min(1)
      .max(12),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: EventPlanDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((d, ctx) => {
    const decided = d.decision !== "pending";
    if (decided !== (d.decidedByStaffProfileId !== null) || decided !== (d.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the draft is decided");
    }
    if (d.decidedAt !== null && at(d.decidedAt) < at(d.createdAt))
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
  });
export type EventPlanDraft = z.infer<typeof EventPlanDraftSchema>;

export const CampusEventInputSchema = z
  .strictObject(CampusEventSchema.shape)
  .omit({
    id: true,
    tenantId: true,
    status: true,
    createdByStaffProfileId: true,
    createdAt: true,
    updatedAt: true,
  })
  .superRefine((event, ctx) => {
    if (at(event.endsAt) <= at(event.startsAt))
      issue(ctx, "endsAt", "endsAt must be after startsAt");
    if ((event.ticketPrice === null) !== (event.currency === null))
      issue(ctx, "currency", "ticketPrice and currency are set together");
  });
export type CampusEventInput = z.infer<typeof CampusEventInputSchema>;

export const CampusEventPatchSchema = z
  .strictObject(CampusEventInputSchema.shape)
  .extend({ status: CampusEventStatusSchema })
  .partial()
  .refine((v) => Object.keys(v).length > 0)
  .superRefine((event, ctx) => {
    if (
      event.startsAt !== undefined &&
      event.endsAt !== undefined &&
      at(event.endsAt) <= at(event.startsAt)
    )
      issue(ctx, "endsAt", "endsAt must be after startsAt");
    if (
      event.ticketPrice !== undefined &&
      event.currency !== undefined &&
      (event.ticketPrice === null) !== (event.currency === null)
    )
      issue(ctx, "currency", "ticketPrice and currency are set together");
  });
export type CampusEventPatch = z.infer<typeof CampusEventPatchSchema>;

export const ClubInputSchema = ClubSchema.omit({ id: true, tenantId: true });
export type ClubInput = z.infer<typeof ClubInputSchema>;
export const ClubPatchSchema = ClubInputSchema.partial().refine((v) => Object.keys(v).length > 0);
export type ClubPatch = z.infer<typeof ClubPatchSchema>;

export const ClubMembershipInputSchema = z
  .strictObject(ClubMembershipSchema.shape)
  .pick({ clubId: true, learnerId: true, role: true });
export type ClubMembershipInput = z.infer<typeof ClubMembershipInputSchema>;

export const EventRegistrationInputSchema = z
  .strictObject(EventRegistrationSchema.shape)
  .pick({
    eventId: true,
    attendeeKind: true,
    attendeeRefId: true,
    guestName: true,
    ticketCount: true,
    payment: true,
    providerReference: true,
  })
  .superRefine((r, ctx) => {
    const guest = r.attendeeKind === "guest";
    if (guest === (r.attendeeRefId !== null))
      issue(ctx, "attendeeRefId", "attendeeRefId is set iff not a guest");
    if (guest !== (r.guestName !== null)) issue(ctx, "guestName", "guestName is set iff a guest");
    if ((r.payment === "online") !== (r.providerReference !== null))
      issue(ctx, "providerReference", "providerReference is set iff paid online");
  });
export type EventRegistrationInput = z.infer<typeof EventRegistrationInputSchema>;

export const DoorCheckInInputSchema = z.strictObject({
  at: UtcDateTimeSchema,
  clientId: z.uuid(),
  deviceId: IdSchema,
});
export type DoorCheckInInput = z.infer<typeof DoorCheckInInputSchema>;

export const HousePointInputSchema = z
  .strictObject(HousePointSchema.shape)
  .pick({
    houseId: true,
    points: true,
    reason: true,
    learnerId: true,
    eventId: true,
  })
  .refine((p) => p.points !== 0, { path: ["points"], message: "points must not be 0" });
export type HousePointInput = z.infer<typeof HousePointInputSchema>;

export const EventPlanDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["accepted", "edited", "rejected"]),
    sections: EventPlanDraftSchema.shape.sections.optional(),
  })
  .refine((v) => (v.decision === "edited") === (v.sections !== undefined), { path: ["sections"] });
export type EventPlanDecisionInput = z.infer<typeof EventPlanDecisionInputSchema>;
