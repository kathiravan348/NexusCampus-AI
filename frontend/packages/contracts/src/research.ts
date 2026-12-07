import { z } from "zod";
import {
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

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

const ResearchTeamMemberSchema = z.strictObject({
  staffProfileId: IdSchema,
  role: z.enum(["principal_investigator", "co_investigator", "researcher", "assistant"]),
});

export const ResearchProjectSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    code: z.string().regex(/^[A-Z0-9][A-Z0-9/-]{1,31}$/),
    title: z.string().trim().min(1).max(300),
    summary: z.string().trim().min(1).max(2000).nullable(),
    status: z.enum(["proposed", "active", "completed", "withdrawn"]),
    startOn: IsoDateSchema,
    endOn: IsoDateSchema.nullable(),
    team: z
      .array(ResearchTeamMemberSchema)
      .min(1)
      .max(30)
      .refine((team) => new Set(team.map((member) => member.staffProfileId)).size === team.length, {
        message: "Team staff profile ids must be unique",
      })
      .refine((team) => team.filter(({ role }) => role === "principal_investigator").length === 1, {
        message: "The team must have exactly one principal investigator",
      }),
    learnerIds: z
      .array(IdSchema)
      .max(30)
      .refine((ids) => new Set(ids).size === ids.length, { message: "Learner ids must be unique" }),
    ...timestamps,
  })
  .refine((row) => row.endOn === null || row.endOn >= row.startOn, {
    message: "endOn is before startOn",
    path: ["endOn"],
  })
  .refine((row) => row.status !== "completed" || row.endOn !== null, {
    message: "Completed projects require endOn",
    path: ["endOn"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type ResearchProject = z.infer<typeof ResearchProjectSchema>;

/** Provider-neutral: no sponsor portal secrets or bank details. A person submits to the sponsor. */
export const ResearchGrantSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    projectId: IdSchema,
    sponsorName: NameSchema,
    sponsorReference: z.string().trim().min(1).max(100).nullable(),
    providerKey: z
      .string()
      .regex(/^[a-z][a-z0-9_]{1,40}$/)
      .nullable(),
    status: z.enum(["drafting", "submitted", "awarded", "declined", "closed"]),
    currency: CurrencyCodeSchema,
    requestedAmount: MinorUnitsSchema.min(1),
    awardedAmount: MinorUnitsSchema.min(1).nullable(),
    submittedAt: UtcDateTimeSchema.nullable(),
    awardedOn: IsoDateSchema.nullable(),
    startsOn: IsoDateSchema.nullable(),
    endsOn: IsoDateSchema.nullable(),
    /** Opaque D126 file id. */
    agreementFileId: IdSchema.nullable(),
    ...timestamps,
  })
  .superRefine((row, ctx) => {
    const hasAward = row.status === "awarded" || row.status === "closed";
    for (const field of ["awardedAmount", "awardedOn", "startsOn", "endsOn"] as const) {
      if (hasAward !== (row[field] !== null)) {
        ctx.addIssue({
          code: "custom",
          message: `${field} must be set only for awarded and closed grants`,
          path: [field],
        });
      }
    }
  })
  .refine((row) => (row.status !== "drafting") === (row.submittedAt !== null), {
    message: "submittedAt is required for every non-drafting status and forbidden while drafting",
    path: ["submittedAt"],
  })
  .refine((row) => row.submittedAt === null || isAtOrAfter(row.submittedAt, row.createdAt), {
    message: "submittedAt is before createdAt",
    path: ["submittedAt"],
  })
  .refine((row) => row.awardedAmount === null || row.awardedAmount <= row.requestedAmount, {
    message: "awardedAmount exceeds requestedAmount",
    path: ["awardedAmount"],
  })
  .refine((row) => row.startsOn === null || row.endsOn === null || row.endsOn > row.startsOn, {
    message: "endsOn must be after startsOn",
    path: ["endsOn"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type ResearchGrant = z.infer<typeof ResearchGrantSchema>;

/** The server posts spend from finance records. Spend is never typed in, and screens show overspend. */
export const ResearchBudgetLineSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    grantId: IdSchema,
    category: z.enum(["staff", "equipment", "consumables", "travel", "overhead", "other"]),
    label: z.string().trim().min(1).max(200),
    currency: CurrencyCodeSchema,
    budgetAmount: MinorUnitsSchema.min(0),
    spentAmount: MinorUnitsSchema.min(0),
    ...timestamps,
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type ResearchBudgetLine = z.infer<typeof ResearchBudgetLineSchema>;
