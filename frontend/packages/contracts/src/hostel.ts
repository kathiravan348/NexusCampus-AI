import { z } from "zod";
import { DietTagSchema, MealServiceSchema } from "./canteen";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { CollectorKindSchema } from "./early-years";

/**
 * M53 hostel & boarding contracts (NEX-503, D192 rules 1 and 2): blocks and rooms, bed allocations, roll calls a
 * warden takes offline (L2), out-passes the M60 gate checks, mess subscriptions, and AI room allocation suggestions a
 * warden decides (A-3…A-5). Roll calls carry no free text: health detail belongs to M61.
 */

const at = (value: string) => Date.parse(value);
const trimmed = (max: number) => z.string().trim().min(1).max(max);
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

/** Captured offline through the outbox (L2). */
const offlineFields = { clientId: z.uuid(), deviceId: IdSchema.nullable() };

export const HostelBlockSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  campusId: IdSchema,
  name: NameSchema,
  gender: z.enum(["male", "female", "mixed"]),
  wardenStaffProfileIds: z
    .array(IdSchema)
    .min(1)
    .max(5)
    .refine(isUnique, { message: "Wardens must be unique" }),
  active: z.boolean(),
});
export type HostelBlock = z.infer<typeof HostelBlockSchema>;

export const HostelRoomSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  blockId: IdSchema,
  number: trimmed(20),
  floor: z.int().min(-2).max(50),
  beds: z.int().min(1).max(12),
  accessible: z.boolean(),
  active: z.boolean(),
});
export type HostelRoom = z.infer<typeof HostelRoomSchema>;

/** One learner in one bed. Server checks: bed ≤ room beds; one active allocation per bed and per learner. */
export const BedAllocationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    roomId: IdSchema,
    bedNumber: z.int().min(1).max(12),
    learnerId: IdSchema,
    fromDate: IsoDateSchema,
    toDate: IsoDateSchema.nullable(),
    status: z.enum(["active", "ended"]),
    /** Set iff `ended`. */
    endedReason: trimmed(200).nullable(),
    allocatedByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((a, ctx) => {
    if (a.toDate !== null && a.toDate < a.fromDate)
      issue(ctx, "toDate", "toDate is before fromDate");
    if ((a.status === "ended") !== (a.endedReason !== null))
      issue(ctx, "endedReason", "endedReason is set iff ended");
  });
export type BedAllocation = z.infer<typeof BedAllocationSchema>;

export const RollCallKindSchema = z.enum(["night", "morning", "other"]);
export type RollCallKind = z.infer<typeof RollCallKindSchema>;

export const RollCallSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  blockId: IdSchema,
  kind: RollCallKindSchema,
  takenAt: UtcDateTimeSchema,
  takenByStaffProfileId: IdSchema,
  ...offlineFields,
});
export type RollCall = z.infer<typeof RollCallSchema>;

export const RollCallStatusSchema = z.enum(["present", "absent", "on_leave", "sick_bay"]);
export type RollCallStatus = z.infer<typeof RollCallStatusSchema>;

/** One learner's mark (L2, append-only; the latest per learner wins). No free text. */
export const RollCallMarkSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  rollCallId: IdSchema,
  learnerId: IdSchema,
  status: RollCallStatusSchema,
  at: UtcDateTimeSchema,
  ...offlineFields,
});
export type RollCallMark = z.infer<typeof RollCallMarkSchema>;

export const OutPassStatusSchema = z.enum([
  "requested",
  "approved",
  "rejected",
  "out",
  "returned",
  "overdue",
]);
export type OutPassStatus = z.infer<typeof OutPassStatusSchema>;

const LEFT = new Set<OutPassStatus>(["out", "returned", "overdue"]);

/**
 * Permission for a boarder to leave campus. The M60 gate log points at the pass. `reason` is personal data and sealed
 * by the build. `guardianApprovedAt` records the guardian's OK; the server, which knows the learner's age, refuses to
 * approve a pass for a learner under 18 without it.
 */
export const OutPassSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    reason: trimmed(300),
    leaveAt: UtcDateTimeSchema,
    returnBy: UtcDateTimeSchema,
    collectorKind: CollectorKindSchema,
    /** Guardian or `AuthorisedPickup` id; set exactly for those two collector kinds. */
    collectorRefId: IdSchema.nullable(),
    status: OutPassStatusSchema,
    guardianApprovedAt: UtcDateTimeSchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    /** Set iff `out`, `returned` or `overdue`. */
    leftAt: UtcDateTimeSchema.nullable(),
    /** Set iff `returned`; not before `leftAt`. */
    returnedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((pass, ctx) => {
    const window = at(pass.returnBy) - at(pass.leaveAt);
    if (window <= 0) issue(ctx, "returnBy", "returnBy must be after leaveAt");
    if (window > THIRTY_DAYS_MS) issue(ctx, "returnBy", "An out-pass covers at most 30 days");
    const withRef = pass.collectorKind === "guardian" || pass.collectorKind === "authorised_person";
    if (withRef !== (pass.collectorRefId !== null)) {
      issue(
        ctx,
        "collectorRefId",
        "collectorRefId is set exactly for guardians and authorised people",
      );
    }
    const decided = pass.status !== "requested";
    if (
      decided !== (pass.decidedByStaffProfileId !== null) ||
      decided !== (pass.decidedAt !== null)
    ) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the pass is decided");
    }
    if (LEFT.has(pass.status) !== (pass.leftAt !== null))
      issue(ctx, "leftAt", "leftAt is set iff the learner left");
    if ((pass.status === "returned") !== (pass.returnedAt !== null)) {
      issue(ctx, "returnedAt", "returnedAt is set iff returned");
    }
    if (pass.leftAt !== null && pass.returnedAt !== null && at(pass.returnedAt) < at(pass.leftAt)) {
      issue(ctx, "returnedAt", "returnedAt is before leftAt");
    }
    if (at(pass.updatedAt) < at(pass.createdAt))
      issue(ctx, "updatedAt", "updatedAt is before createdAt");
  });
export type OutPass = z.infer<typeof OutPassSchema>;

export const MessSubscriptionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    blockId: IdSchema,
    services: z
      .array(MealServiceSchema)
      .min(1)
      .max(4)
      .refine(isUnique, { message: "Services must be unique" }),
    fromDate: IsoDateSchema,
    toDate: IsoDateSchema,
    dietTags: z
      .array(DietTagSchema)
      .max(6)
      .refine(isUnique, { message: "Diet tags must be unique" }),
  })
  .refine((m) => m.toDate >= m.fromDate, {
    message: "toDate is before fromDate",
    path: ["toDate"],
  });
export type MessSubscription = z.infer<typeof MessSubscriptionSchema>;

export const AllocationDecisionSchema = z.enum(["pending", "accepted", "edited", "rejected"]);
export type AllocationDecision = z.infer<typeof AllocationDecisionSchema>;

/**
 * AI room allocation suggestion. Reasons come from year group, room size, an accessibility yes / no and stated
 * preferences — never health detail. A warden decides.
 */
export const AllocationSuggestionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    blockId: IdSchema,
    aiGenerated: z.literal(true),
    proposals: z
      .array(
        z.strictObject({
          learnerId: IdSchema,
          roomId: IdSchema,
          bedNumber: z.int().min(1).max(12),
        }),
      )
      .min(1)
      .max(100),
    reasons: z.array(trimmed(300)).min(1).max(5),
    decision: AllocationDecisionSchema,
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((s, ctx) => {
    if (!isUnique(s.proposals.map((p) => p.learnerId)))
      issue(ctx, "proposals", "One proposal per learner");
    if (!isUnique(s.proposals.map((p) => `${p.roomId}#${p.bedNumber}`))) {
      issue(ctx, "proposals", "One proposal per bed");
    }
    const decided = s.decision !== "pending";
    if (decided !== (s.decidedByStaffProfileId !== null) || decided !== (s.decidedAt !== null)) {
      issue(ctx, "decidedAt", "decider and decidedAt are set iff the suggestion is decided");
    }
    if (s.decidedAt !== null && at(s.decidedAt) < at(s.createdAt))
      issue(ctx, "decidedAt", "decidedAt is before createdAt");
  });
export type AllocationSuggestion = z.infer<typeof AllocationSuggestionSchema>;

export const HostelBlockInputSchema = HostelBlockSchema.omit({ id: true, tenantId: true });
export type HostelBlockInput = z.infer<typeof HostelBlockInputSchema>;
export const HostelRoomInputSchema = HostelRoomSchema.omit({ id: true, tenantId: true });
export type HostelRoomInput = z.infer<typeof HostelRoomInputSchema>;
export const BedAllocationInputSchema = z
  .strictObject({
    roomId: IdSchema,
    bedNumber: BedAllocationSchema.shape.bedNumber,
    learnerId: IdSchema,
    fromDate: IsoDateSchema,
    toDate: IsoDateSchema.nullable(),
  })
  .refine((a) => a.toDate === null || a.toDate >= a.fromDate, {
    path: ["toDate"],
    message: "toDate is before fromDate",
  });
export type BedAllocationInput = z.infer<typeof BedAllocationInputSchema>;
export const BedAllocationEndInputSchema = z.strictObject({ endedReason: trimmed(200) });
export type BedAllocationEndInput = z.infer<typeof BedAllocationEndInputSchema>;
export const MessSubscriptionInputSchema = z
  .strictObject(MessSubscriptionSchema.shape)
  .omit({ id: true, tenantId: true })
  .refine((m) => m.toDate >= m.fromDate, {
    path: ["toDate"],
    message: "toDate is before fromDate",
  });
export type MessSubscriptionInput = z.infer<typeof MessSubscriptionInputSchema>;
export const RollCallInputSchema = RollCallSchema.omit({
  id: true,
  tenantId: true,
  takenByStaffProfileId: true,
}).extend({ deviceId: IdSchema });
export type RollCallInput = z.infer<typeof RollCallInputSchema>;
export const RollCallMarkInputSchema = RollCallMarkSchema.omit({ id: true, tenantId: true }).extend(
  {
    deviceId: IdSchema,
  },
);
export type RollCallMarkInput = z.infer<typeof RollCallMarkInputSchema>;
export const OutPassRequestInputSchema = z
  .strictObject({
    learnerId: IdSchema,
    reason: OutPassSchema.shape.reason,
    leaveAt: UtcDateTimeSchema,
    returnBy: UtcDateTimeSchema,
    collectorKind: CollectorKindSchema,
    collectorRefId: IdSchema.nullable(),
  })
  .superRefine((pass, ctx) => {
    const window = at(pass.returnBy) - at(pass.leaveAt);
    if (window <= 0 || window > THIRTY_DAYS_MS) issue(ctx, "returnBy", "Invalid pass window");
    const withRef = pass.collectorKind === "guardian" || pass.collectorKind === "authorised_person";
    if (withRef !== (pass.collectorRefId !== null))
      issue(ctx, "collectorRefId", "Invalid collector reference");
  });
export type OutPassRequestInput = z.infer<typeof OutPassRequestInputSchema>;
export const OutPassDecisionInputSchema = z.strictObject({
  decision: z.enum(["approved", "rejected"]),
});
export type OutPassDecisionInput = z.infer<typeof OutPassDecisionInputSchema>;
export const AllocationSuggestionDecisionInputSchema = z.strictObject({
  decision: z.enum(["accepted", "edited", "rejected"]),
});
export type AllocationSuggestionDecisionInput = z.infer<
  typeof AllocationSuggestionDecisionInputSchema
>;
