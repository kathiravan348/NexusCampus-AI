import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };

/** Normalize optional seconds and trailing fractional zeroes for exact UTC ordering. */
function utcSortKey(value: string): string {
  const [whole = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${whole.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

const isAtOrAfter = (value: string, earlier: string) => utcSortKey(value) >= utcSortKey(earlier);
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  isAtOrAfter(updatedAt, createdAt);
const timestampOrderIssue = { message: "updatedAt is before createdAt", path: ["updatedAt"] };

export const ResearchPublicationAuthorSchema = z
  .strictObject({
    order: z.int().min(1).max(50),
    staffProfileId: IdSchema.nullable(),
    learnerId: IdSchema.nullable(),
    externalName: NameSchema.nullable(),
  })
  .refine(
    ({ staffProfileId, learnerId, externalName }) =>
      [staffProfileId, learnerId, externalName].filter((value) => value !== null).length === 1,
    { message: "Exactly one author identity must be set" },
  );
export type ResearchPublicationAuthor = z.infer<typeof ResearchPublicationAuthorSchema>;

const publicationAuthors = z
  .array(ResearchPublicationAuthorSchema)
  .min(1)
  .max(50)
  .refine(
    (authors) =>
      authors.every(({ order }) => order <= authors.length) &&
      new Set(authors.map(({ order }) => order)).size === authors.length,
    { message: "Author orders must run from 1 through the number of authors" },
  )
  .superRefine((authors, ctx) => {
    for (const field of ["staffProfileId", "learnerId"] as const) {
      const ids = authors.map((author) => author[field]).filter((id) => id !== null);
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({ code: "custom", message: `Author ${field} values must be unique` });
      }
    }
  });

export const ResearchPublicationSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    projectId: IdSchema.nullable(),
    kind: z.enum([
      "journal_article",
      "conference_paper",
      "book",
      "book_chapter",
      "thesis",
      "report",
      "dataset",
      "other",
    ]),
    title: z.string().trim().min(1).max(500),
    venue: z.string().trim().min(1).max(300).nullable(),
    status: z.enum(["draft", "submitted", "accepted", "published", "rejected"]),
    doi: z
      .string()
      .regex(/^10\.\d{4,9}\/[^\s]{1,200}$/)
      .nullable(),
    publishedOn: IsoDateSchema.nullable(),
    authors: publicationAuthors,
    /** Opaque D126 file id. */
    fileId: IdSchema.nullable(),
    openAccess: z.boolean(),
    ...timestamps,
  })
  .refine((row) => (row.status === "published") === (row.publishedOn !== null), {
    message: "publishedOn must be set only for published publications",
    path: ["publishedOn"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type ResearchPublication = z.infer<typeof ResearchPublicationSchema>;

/** A person on the committee decides (A-4). The record excludes participant names and consent data (V-2). */
export const ResearchEthicsApprovalSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    projectId: IdSchema,
    committeeName: NameSchema,
    reference: z.string().trim().min(1).max(100).nullable(),
    riskLevel: z.enum(["minimal", "low", "moderate", "high"]),
    involvesHumanParticipants: z.boolean(),
    involvesMinors: z.boolean(),
    status: z.enum([
      "draft",
      "submitted",
      "approved",
      "approved_with_conditions",
      "rejected",
      "expired",
      "withdrawn",
    ]),
    submittedAt: UtcDateTimeSchema.nullable(),
    decidedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    conditions: z.string().trim().min(1).max(1000).nullable(),
    validFrom: IsoDateSchema.nullable(),
    validUntil: IsoDateSchema.nullable(),
    /** Opaque D126 file id. */
    decisionFileId: IdSchema.nullable(),
    ...timestamps,
  })
  .superRefine((row, ctx) => {
    const hasValidity =
      row.status === "approved" ||
      row.status === "approved_with_conditions" ||
      row.status === "expired";
    const hasDecision = hasValidity || row.status === "rejected";
    const requiredFields = [
      ["submittedAt", row.status !== "draft"],
      ["decidedByStaffProfileId", hasDecision],
      ["decidedAt", hasDecision],
      ["conditions", row.status === "approved_with_conditions"],
      ["validFrom", hasValidity],
      ["validUntil", hasValidity],
    ] as const;
    for (const [field, required] of requiredFields) {
      if (required !== (row[field] !== null)) {
        ctx.addIssue({
          code: "custom",
          message: `${field} must be ${required ? "set" : "null"} for ${row.status} approvals`,
          path: [field],
        });
      }
    }
  })
  .refine((row) => !row.involvesMinors || row.involvesHumanParticipants, {
    message: "Research involving minors must involve human participants",
    path: ["involvesHumanParticipants"],
  })
  .refine(
    (row) => row.validFrom === null || row.validUntil === null || row.validUntil > row.validFrom,
    { message: "validUntil must be after validFrom", path: ["validUntil"] },
  )
  .refine((row) => row.submittedAt === null || isAtOrAfter(row.submittedAt, row.createdAt), {
    message: "submittedAt is before createdAt",
    path: ["submittedAt"],
  })
  .refine(
    (row) =>
      row.decidedAt === null ||
      row.submittedAt === null ||
      isAtOrAfter(row.decidedAt, row.submittedAt),
    { message: "decidedAt is before submittedAt", path: ["decidedAt"] },
  )
  .refine(validTimestampOrder, timestampOrderIssue);
export type ResearchEthicsApproval = z.infer<typeof ResearchEthicsApprovalSchema>;

/** Input for recording a committee member's decision on a submitted ethics application (M71, A-4, NEX-431). */
export const ResearchEthicsDecisionInputSchema = z
  .strictObject({
    decision: z.enum(["approved", "approved_with_conditions", "rejected"]),
    conditions: z.string().trim().min(1).max(1000).nullable(),
    validFrom: IsoDateSchema.nullable(),
    validUntil: IsoDateSchema.nullable(),
  })
  .superRefine((input, ctx) => {
    const hasValidity =
      input.decision === "approved" || input.decision === "approved_with_conditions";
    const requiredFields = [
      ["conditions", input.decision === "approved_with_conditions"],
      ["validFrom", hasValidity],
      ["validUntil", hasValidity],
    ] as const;
    for (const [field, required] of requiredFields) {
      if (required !== (input[field] !== null)) {
        ctx.addIssue({
          code: "custom",
          message: `${field} must be ${required ? "set" : "null"} for ${input.decision} decisions`,
          path: [field],
        });
      }
    }
  })
  .refine(
    (input) =>
      input.validFrom === null || input.validUntil === null || input.validUntil > input.validFrom,
    { message: "validUntil must be after validFrom", path: ["validUntil"] },
  );
export type ResearchEthicsDecisionInput = z.infer<typeof ResearchEthicsDecisionInputSchema>;
