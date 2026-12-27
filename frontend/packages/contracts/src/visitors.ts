import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, PhoneE164Schema, UtcDateTimeSchema } from "./common";
import { SignedUploadFormSchema } from "./portfolios";

/**
 * M60 visitors & gate contracts (NEX-495, D192): visitor passes from pre-registration to check-out, an append-only
 * gate log that a gate device keeps offline for days (L3), and gate restrictions the gate and pickups must respect.
 * Pickups at the gate reuse `PickupCheckSchema` from `./early-years` for every institution type (no new shape).
 */

const at = (value: string) => Date.parse(value);
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const trimmed = (max: number) => z.string().trim().min(1).max(max);

export const VisitorKindSchema = z.enum([
  "guest",
  "guardian_visit",
  "contractor",
  "delivery",
  "interviewee",
  "official",
  "other",
]);
export type VisitorKind = z.infer<typeof VisitorKindSchema>;

export const VisitorPassStatusSchema = z.enum([
  "pre_registered",
  "checked_in",
  "checked_out",
  "cancelled",
  "denied",
]);
export type VisitorPassStatus = z.infer<typeof VisitorPassStatusSchema>;

export const IdDocumentKindSchema = z.enum(["national_id", "passport", "driving_licence", "other"]);
export type IdDocumentKind = z.infer<typeof IdDocumentKindSchema>;

/** D126 opaque file id: no URL, no storage path. */
const FileIdSchema = z.string().regex(/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$/, {
  message: "Must be an opaque file id",
});

const visitorFields = {
  campusId: IdSchema,
  visitorName: NameSchema,
  visitorPhone: PhoneE164Schema.nullable(),
  organisation: trimmed(100).nullable(),
  kind: VisitorKindSchema,
  purpose: trimmed(200),
  hostStaffProfileId: IdSchema.nullable(),
  expectedFrom: UtcDateTimeSchema,
  expectedTo: UtcDateTimeSchema,
};

const checkInFields = {
  idDocumentKind: IdDocumentKindSchema.nullable(),
  idDocumentLast4: z
    .string()
    .regex(/^[A-Za-z0-9]{4}$/, { message: "Only the last four characters" })
    .nullable(),
  badgeNumber: trimmed(20).nullable(),
};

function passWindow(pass: { expectedFrom: string; expectedTo: string }, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  const window = at(pass.expectedTo) - at(pass.expectedFrom);
  if (window <= 0) issue("expectedTo", "expectedTo must be after expectedFrom");
  if (window > SEVEN_DAYS_MS) issue("expectedTo", "A pass covers at most 7 days");
}

function documentPair(
  pass: { idDocumentKind: IdDocumentKind | null; idDocumentLast4: string | null },
  ctx: z.RefinementCtx,
) {
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  if ((pass.idDocumentKind === null) !== (pass.idDocumentLast4 === null)) {
    issue("idDocumentLast4", "Document kind and last four are set together");
  }
}

export const VisitorPassCreateInputSchema = z.strictObject(visitorFields).superRefine(passWindow);
export type VisitorPassCreateInput = z.infer<typeof VisitorPassCreateInputSchema>;

export const VisitorCheckInInputSchema = z.strictObject(checkInFields).superRefine(documentPair);
export type VisitorCheckInInput = z.infer<typeof VisitorCheckInInputSchema>;

export const VisitorDenyInputSchema = z.strictObject({ reason: trimmed(300) });
export type VisitorDenyInput = z.infer<typeof VisitorDenyInputSchema>;

/**
 * One visit. A full identity number never appears in a contract (D192 rule 5): only the document kind and its last
 * four characters. `deniedReason` is personal data.
 */
export const VisitorPassSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ...visitorFields,
    status: VisitorPassStatusSchema,
    ...checkInFields,
    photoFileId: FileIdSchema.nullable(),
    /** Set iff `checked_in` or `checked_out`. */
    checkedInAt: UtcDateTimeSchema.nullable(),
    /** Set iff `checked_out`; not before `checkedInAt`. */
    checkedOutAt: UtcDateTimeSchema.nullable(),
    /** Set iff `denied`. Personal data. */
    deniedReason: trimmed(300).nullable(),
    /** Only if `denied`; null when it is not known, for old refusals (D351). */
    deniedAt: UtcDateTimeSchema.nullable(),
    createdByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .superRefine((pass, ctx) => {
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    passWindow(pass, ctx);
    documentPair(pass, ctx);
    const inside = pass.status === "checked_in" || pass.status === "checked_out";
    if (inside !== (pass.checkedInAt !== null))
      issue("checkedInAt", "checkedInAt is set iff checked in or out");
    if (pass.deniedAt !== null && pass.status !== "denied")
      issue("deniedAt", "deniedAt is set only if denied");
    if ((pass.status === "checked_out") !== (pass.checkedOutAt !== null)) {
      issue("checkedOutAt", "checkedOutAt is set iff checked out");
    }
    if (
      pass.checkedInAt !== null &&
      pass.checkedOutAt !== null &&
      at(pass.checkedOutAt) < at(pass.checkedInAt)
    ) {
      issue("checkedOutAt", "checkedOutAt is before checkedInAt");
    }
    if ((pass.status === "denied") !== (pass.deniedReason !== null)) {
      issue("deniedReason", "deniedReason is set iff denied");
    }
    if (at(pass.updatedAt) < at(pass.createdAt))
      issue("updatedAt", "updatedAt is before createdAt");
  });
export type VisitorPass = z.infer<typeof VisitorPassSchema>;

/** A visitor's photo (D280): one picture per pass, checked by the server before the pass shows it. */
export const VISITOR_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const VisitorPhotoUploadRequestSchema = z.strictObject({
  contentType: z.enum(["image/jpeg", "image/png"]),
  sizeBytes: z.int().min(1).max(VISITOR_PHOTO_MAX_BYTES),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
});
export type VisitorPhotoUploadRequest = z.infer<typeof VisitorPhotoUploadRequestSchema>;

export const VisitorPhotoUploadSchema = z.strictObject({
  fileId: FileIdSchema,
  upload: SignedUploadFormSchema,
});
export type VisitorPhotoUpload = z.infer<typeof VisitorPhotoUploadSchema>;

/**
 * What a gate needs to see on a printed badge (D280), only while the visitor is on site. It never holds the phone
 * number, the identity document or the purpose of the visit.
 */
export const VisitorBadgeSchema = z.strictObject({
  passId: IdSchema,
  institutionName: z.string().min(1),
  campusName: z.string().min(1),
  visitorName: trimmed(200),
  organisation: trimmed(100).nullable(),
  kind: VisitorKindSchema,
  hostName: z.string().min(1).nullable(),
  badgeNumber: trimmed(20).nullable(),
  validUntil: UtcDateTimeSchema,
});
export type VisitorBadge = z.infer<typeof VisitorBadgeSchema>;

export const GateDirectionSchema = z.enum(["in", "out"]);
export type GateDirection = z.infer<typeof GateDirectionSchema>;

export const GateSubjectKindSchema = z.enum(["visitor", "staff", "learner", "vehicle"]);
export type GateSubjectKind = z.infer<typeof GateSubjectKindSchema>;

export const GateMethodSchema = z.enum(["badge", "card", "qr", "manual"]);
export type GateMethod = z.infer<typeof GateMethodSchema>;

const entryFields = {
  campusId: IdSchema,
  gateId: IdSchema,
  at: UtcDateTimeSchema,
  direction: GateDirectionSchema,
  subjectKind: GateSubjectKindSchema,
  /** Visitor pass or role profile id; set iff the subject is not a vehicle. */
  subjectRefId: IdSchema.nullable(),
  /** Set iff the subject is a vehicle. */
  vehiclePlate: z
    .string()
    .regex(/^[A-Z0-9][A-Z0-9 -]{1,14}$/, { message: "Uppercase plate, 2–15 characters" })
    .nullable(),
  method: GateMethodSchema,
  correctsEntryId: IdSchema.nullable(),
  clientId: z.uuid(),
  deviceId: IdSchema.nullable(),
};

const GateLogEntryInputObject = z.strictObject(entryFields);

function gateSubject(entry: z.infer<typeof GateLogEntryInputObject>, ctx: z.RefinementCtx) {
  const vehicle = entry.subjectKind === "vehicle";
  if (vehicle === (entry.subjectRefId !== null)) {
    ctx.addIssue({
      code: "custom",
      path: ["subjectRefId"],
      message: "subjectRefId is set iff not a vehicle",
    });
  }
  if (vehicle !== (entry.vehiclePlate !== null)) {
    ctx.addIssue({
      code: "custom",
      path: ["vehiclePlate"],
      message: "vehiclePlate is set iff a vehicle",
    });
  }
}

export const GateLogEntryInputSchema = GateLogEntryInputObject.superRefine(gateSubject);
export type GateLogEntryInput = z.infer<typeof GateLogEntryInputSchema>;

/**
 * One pass through a gate (L3: recorded offline on the gate device and synced later). Append-only: a correction is a
 * new entry pointing at the one it corrects. Learner rows are location data of minors; retention comes from M06.
 */
export const GateLogEntrySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ...entryFields,
    recordedByStaffProfileId: IdSchema,
  })
  .superRefine((entry, ctx) => {
    gateSubject(entry, ctx);
    if (entry.correctsEntryId === entry.id) {
      ctx.addIssue({
        code: "custom",
        path: ["correctsEntryId"],
        message: "An entry cannot correct itself",
      });
    }
  });
export type GateLogEntry = z.infer<typeof GateLogEntrySchema>;

export const GateRestrictionKindSchema = z.enum(["deny_entry", "custody_limit", "pickup_blocked"]);
export type GateRestrictionKind = z.infer<typeof GateRestrictionKindSchema>;

const restrictionFields = {
  kind: GateRestrictionKindSchema,
  subjectName: NameSchema,
  /** Set iff the restriction is about a learner (`custody_limit`, `pickup_blocked`). */
  learnerId: IdSchema.nullable(),
  note: trimmed(500),
  activeFrom: IsoDateSchema,
  activeTo: IsoDateSchema.nullable(),
};

const GateRestrictionCreateInputObject = z.strictObject(restrictionFields);

function restrictionRules(
  restriction: z.infer<typeof GateRestrictionCreateInputObject>,
  ctx: z.RefinementCtx,
) {
  if ((restriction.kind === "deny_entry") === (restriction.learnerId !== null)) {
    ctx.addIssue({
      code: "custom",
      path: ["learnerId"],
      message: "learnerId is set iff about a learner",
    });
  }
  if (restriction.activeTo !== null && restriction.activeTo < restriction.activeFrom) {
    ctx.addIssue({
      code: "custom",
      path: ["activeTo"],
      message: "activeTo is before activeFrom",
    });
  }
}

export const GateRestrictionCreateInputSchema =
  GateRestrictionCreateInputObject.superRefine(restrictionRules);
export type GateRestrictionCreateInput = z.infer<typeof GateRestrictionCreateInputSchema>;

/** A person the gate must stop, or a limit on who may collect a learner. `note` is restricted and sealed by the build. */
export const GateRestrictionSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    ...restrictionFields,
    createdByStaffProfileId: IdSchema,
    createdAt: UtcDateTimeSchema,
  })
  .superRefine(restrictionRules);
export type GateRestriction = z.infer<typeof GateRestrictionSchema>;

export const GateRestrictionEndInputSchema = z.strictObject({ activeTo: IsoDateSchema });
export type GateRestrictionEndInput = z.infer<typeof GateRestrictionEndInputSchema>;
