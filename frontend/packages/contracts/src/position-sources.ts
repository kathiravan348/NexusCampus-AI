import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { VehiclePositionSchema } from "./transport";
export const PositionSourceSchema = z.enum(["tracker", "gps", "driver", "staff"]);
export type PositionSource = z.infer<typeof PositionSourceSchema>;
const signed = z.enum(["tracker", "gps"]),
  phone = z.enum(["driver", "staff"]),
  days = z.int().min(1).max(36500);
const settings = z.strictObject({
  vehicleId: IdSchema,
  main: PositionSourceSchema,
  backup: PositionSourceSchema.nullable(),
  silence: z.int().min(30).max(3600),
  days: days.nullable(),
});
export const SourceSettingsSchema = settings.refine((v) => v.main !== v.backup);
export const SourceStatusSchema = settings.extend({
  active: PositionSourceSchema.nullable(),
  registered: z.array(signed),
});
export const TrackerRegistrationSchema = z.strictObject({
  vehicleId: IdSchema,
  source: signed,
  certificate: z
    .string()
    .max(4096)
    .regex(/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----$/)
    .nullable(),
});
export const PositionExpirySchema = z.strictObject({
  vehicleId: IdSchema,
  tripId: IdSchema,
  at: UtcDateTimeSchema,
  days,
});
export const PhoneOptionSchema = z.strictObject({
  vehicleId: IdSchema,
  tripId: IdSchema,
  source: phone,
  route: z.string(),
  available: z.boolean(),
});
export const PhoneSampleSchema = VehiclePositionSchema.extend({ source: phone });
export const PositionReceiptSchema = z.strictObject({
  at: UtcDateTimeSchema,
  accepted: z.boolean(),
});
export type SourceSettings = z.infer<typeof SourceSettingsSchema>;
export type TrackerRegistration = z.infer<typeof TrackerRegistrationSchema>;
export type PositionExpiry = z.infer<typeof PositionExpirySchema>;
export type PhoneSample = z.infer<typeof PhoneSampleSchema>;
export type SourceStatus = z.infer<typeof SourceStatusSchema>;
export type PhoneOption = z.infer<typeof PhoneOptionSchema>;
