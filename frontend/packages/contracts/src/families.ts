import { z } from "zod";
import {
  EmailSchema,
  IdSchema,
  IsoDateSchema,
  LocaleSchema,
  NameSchema,
  PhoneE164Schema,
  UtcDateTimeSchema,
} from "./common";
import { AddressSchema } from "./tenancy";

export const FamilyPaperInputSchema = z.strictObject({
  learnerPersonId: IdSchema,
  kind: z.enum(["contacts", "cards"]),
});
export type FamilyPaperInput = z.infer<typeof FamilyPaperInputSchema>;
export const FamilyPaperSchema = z.strictObject({
  learner: NameSchema,
  asOf: IsoDateSchema,
  rows: z.array(z.strictObject({ name: NameSchema, phone: PhoneE164Schema.nullable() })),
});
export type FamilyPaper = z.infer<typeof FamilyPaperSchema>;

const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  Date.parse(updatedAt) >= Date.parse(createdAt);
const timestampOrderIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};
const hasUniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length;

export const GuardianRelationshipKindSchema = z.enum([
  "mother",
  "father",
  "parent",
  "step_parent",
  "grandparent",
  "legal_guardian",
  "foster_carer",
  "adult_sibling",
  "other",
]);
export type GuardianRelationshipKind = z.infer<typeof GuardianRelationshipKindSchema>;

export const PickupRightSchema = z.enum(["allowed", "not_allowed", "court_restricted"]);
export type PickupRight = z.infer<typeof PickupRightSchema>;

const validRelationshipDates = ({
  effectiveFrom,
  effectiveTo,
}: {
  effectiveFrom: string;
  effectiveTo: string | null;
}) => effectiveTo === null || effectiveTo >= effectiveFrom;
const relationshipDatesIssue = {
  message: "effectiveTo is before effectiveFrom",
  path: ["effectiveTo"],
};

const guardianRelationshipBase = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    guardianPersonId: IdSchema,
    learnerPersonId: IdSchema,
    kind: GuardianRelationshipKindSchema,
    parentalResponsibility: z.boolean(),
    livesWithLearner: z.boolean(),
    contactPriority: z.int().min(1).max(10),
    pickupRight: PickupRightSchema,
    /** Personal data (V-7). */
    courtOrderNote: z.string().trim().min(1).max(500).nullable(),
    effectiveFrom: IsoDateSchema,
    effectiveTo: IsoDateSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((relationship) => relationship.guardianPersonId !== relationship.learnerPersonId, {
    message: "guardianPersonId and learnerPersonId must differ",
    path: ["guardianPersonId"],
  });

/**
 * Extends the Stage 1 guardian link used for sign-in scoping (M02).
 * The Stage 3 build keeps the records in step.
 */
export const GuardianRelationshipSchema = guardianRelationshipBase
  .refine(
    (relationship) =>
      (relationship.courtOrderNote !== null) === (relationship.pickupRight === "court_restricted"),
    {
      message: "courtOrderNote is set exactly when pickupRight is court_restricted",
      path: ["courtOrderNote"],
    },
  )
  .refine(validRelationshipDates, relationshipDatesIssue)
  .refine(validTimestampOrder, timestampOrderIssue);
export type GuardianRelationship = z.infer<typeof GuardianRelationshipSchema>;

/** Read view preserves the pickup restriction even when the court note is masked. */
export const GuardianRelationshipViewSchema = guardianRelationshipBase
  .refine(
    (relationship) =>
      relationship.courtOrderNote === null || relationship.pickupRight === "court_restricted",
    {
      message: "courtOrderNote is only allowed when pickupRight is court_restricted",
      path: ["courtOrderNote"],
    },
  )
  .refine(validRelationshipDates, relationshipDatesIssue)
  .refine(validTimestampOrder, timestampOrderIssue);
export type GuardianRelationshipView = z.infer<typeof GuardianRelationshipViewSchema>;

export const HouseholdSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    /** A household's home address is personal data (V-7). */
    address: AddressSchema.nullable(),
    learnerPersonIds: z.array(IdSchema).min(1).max(20).refine(hasUniqueIds, {
      message: "learnerPersonIds must be unique",
    }),
    guardianPersonIds: z.array(IdSchema).max(10).refine(hasUniqueIds, {
      message: "guardianPersonIds must be unique",
    }),
    primaryLanguage: LocaleSchema.nullable(),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type Household = z.infer<typeof HouseholdSchema>;

/** A non-guardian authorised to collect a learner during the specified validity window. */
export const AuthorisedPickupSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerPersonId: IdSchema,
    name: NameSchema,
    phone: PhoneE164Schema,
    relationshipLabel: z.string().trim().min(1).max(60),
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.nullable(),
    addedByPersonId: IdSchema,
    createdAt: UtcDateTimeSchema,
  })
  .refine((pickup) => pickup.validTo === null || pickup.validTo >= pickup.validFrom, {
    message: "validTo is before validFrom",
    path: ["validTo"],
  });
export type AuthorisedPickup = z.infer<typeof AuthorisedPickupSchema>;

export const FamilySavedSchema = z.strictObject({ id: IdSchema });
export const HouseholdInputSchema = z.strictObject({
  name: HouseholdSchema.shape.name,
  address: AddressSchema.nullable(),
  primaryLanguage: LocaleSchema.nullable(),
  learnerPersonIds: HouseholdSchema.shape.learnerPersonIds,
  guardianPersonIds: HouseholdSchema.shape.guardianPersonIds,
});
const fields = guardianRelationshipBase.shape;
const editFields = {
  kind: fields.kind,
  parentalResponsibility: fields.parentalResponsibility,
  livesWithLearner: fields.livesWithLearner,
  contactPriority: fields.contactPriority,
  pickupRight: fields.pickupRight,
  courtOrderNote: fields.courtOrderNote,
  effectiveFrom: fields.effectiveFrom,
  effectiveTo: fields.effectiveTo,
};
const noteValid = (r: { courtOrderNote: string | null; pickupRight: PickupRight }) =>
  (r.courtOrderNote !== null) === (r.pickupRight === "court_restricted");
export const GuardianEditSchema = z
  .strictObject(editFields)
  .refine(validRelationshipDates, relationshipDatesIssue)
  .refine(noteValid);
export const GuardianInputSchema = z
  .strictObject({
    ...editFields,
    learnerPersonId: IdSchema,
    guardianPersonId: IdSchema.nullable(),
    newGuardian: z
      .strictObject({
        legalName: NameSchema,
        phone: PhoneE164Schema.nullable(),
        email: EmailSchema.nullable(),
        confirmedDistinct: z.boolean().default(false),
      })
      .nullable(),
  })
  .refine(validRelationshipDates, relationshipDatesIssue)
  .refine(noteValid)
  .refine(
    (r) =>
      (r.guardianPersonId === null) !== (r.newGuardian === null) &&
      r.guardianPersonId !== r.learnerPersonId,
  );
export const LiftInputSchema = z.strictObject({
  proof: z.string().trim().min(1).max(500),
  pickupRight: z.enum(["allowed", "not_allowed"]),
});
export const PickupInputSchema = z
  .strictObject({
    learnerPersonId: IdSchema,
    name: NameSchema,
    phone: PhoneE164Schema,
    relationshipLabel: AuthorisedPickupSchema.shape.relationshipLabel,
    validFrom: IsoDateSchema,
    validTo: IsoDateSchema.nullable(),
  })
  .refine((r) => !r.validTo || r.validTo >= r.validFrom);
export const PickupEndSchema = z.strictObject({ validTo: IsoDateSchema });
export type FamilyWrite =
  | { kind: "households"; id?: string; body: z.infer<typeof HouseholdInputSchema> }
  | { kind: "guardian-relationships"; body: z.infer<typeof GuardianInputSchema>; id?: never }
  | { kind: "guardian-relationships"; id: string; body: z.infer<typeof GuardianEditSchema> }
  | { kind: "lift"; id: string; body: z.infer<typeof LiftInputSchema> }
  | { kind: "authorised-pickups"; body: z.infer<typeof PickupInputSchema>; id?: never }
  | { kind: "authorised-pickups"; id: string; body: z.infer<typeof PickupEndSchema> };
