import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { JourneyPersonKindSchema } from "./journey";
import { TripStatusSchema } from "./trips";

/**
 * M66 trip readiness and family count messages (NEX-837, D333 rules 4 and 6). Worked out on each read, never stored.
 * Money never blocks a trip, and only a trip manager sees whose cost is open.
 */

const name = z.string().trim().min(1).max(200);
const count = z.int().min(0);

export const TripSafetyCodeSchema = z.enum([
  "risk_approval",
  "consent",
  "staff_active",
  "bus_places",
  "bus_checks",
  "driving_hours",
  "night_duty",
  "night_rooms",
]);
export type TripSafetyCode = z.infer<typeof TripSafetyCodeSchema>;

export const TripReadinessCodeSchema = z.enum([
  ...TripSafetyCodeSchema.options,
  "cost",
  "school_contact",
  "groups",
]);
export type TripReadinessCode = z.infer<typeof TripReadinessCodeSchema>;

export const TripReadinessStateSchema = z.enum(["done", "open", "unchecked"]);
export type TripReadinessState = z.infer<typeof TripReadinessStateSchema>;

export const TripReadinessItemSchema = z
  .strictObject({
    code: TripReadinessCodeSchema,
    safety: z.boolean(),
    state: TripReadinessStateSchema,
    openCount: count.nullable(),
    people: z
      .array(z.strictObject({ kind: JourneyPersonKindSchema, refId: IdSchema, name }))
      .max(600),
    waivedCount: count.nullable(),
  })
  .refine((item) => item.safety === TripSafetyCodeSchema.safeParse(item.code).success, {
    path: ["safety"],
    message: "Only the safety items block a trip",
  });
export type TripReadinessItem = z.infer<typeof TripReadinessItemSchema>;

export const TripConsentVersionSchema = z.strictObject({
  version: z.int().min(1),
  givenCount: count,
  waiting: z
    .array(z.strictObject({ learnerId: IdSchema, name, state: z.enum(["missing", "refused"]) }))
    .max(500),
});
export type TripConsentVersion = z.infer<typeof TripConsentVersionSchema>;

export const TripReadinessSchema = z
  .strictObject({
    tripId: IdSchema,
    tripVersion: z.int().min(1),
    tripStatus: TripStatusSchema,
    ready: z.boolean(),
    items: z.array(TripReadinessItemSchema).max(20),
    consentVersions: z.array(TripConsentVersionSchema),
  })
  .refine((view) => view.ready === !view.items.some((i) => i.safety && i.state === "open"), {
    path: ["ready"],
    message: "A trip is ready only when no safety item is open",
  });
export type TripReadiness = z.infer<typeof TripReadinessSchema>;

export const TripMessageKindSchema = z.enum(["left", "arrived", "returned"]);
export type TripMessageKind = z.infer<typeof TripMessageKindSchema>;

export const TripMessagesSchema = z.strictObject({
  tripId: IdSchema,
  items: z.array(
    z.strictObject({
      id: IdSchema,
      learnerId: IdSchema,
      name,
      kind: TripMessageKindSchema,
      countedAt: UtcDateTimeSchema,
    }),
  ),
});
export type TripMessages = z.infer<typeof TripMessagesSchema>;
