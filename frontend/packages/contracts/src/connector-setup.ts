import { z } from "zod";
import { IdSchema, UtcDateTimeSchema } from "./common";
import { SyncEntitySchema } from "./integrations";
const provider = z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/);
const minutes = z.int().min(1).max(525600);
export const AdapterCategorySchema = z.enum([
  "school",
  "payments",
  "sms",
  "whatsapp",
  "email",
  "devices",
]);
export const ConnectorMonitorSchema = z.strictObject({ minutes });
export const ConnectorProbeSchema = z.strictObject({ provider, minutes });
export const ConnectorEnableSchema = z.strictObject({ testId: IdSchema });
export const ConnectorRetrySchema = z.strictObject({
  jobId: IdSchema,
  fields: z.array(z.string().min(1)).min(1).max(200),
});
export const ConnectorStatusSchema = z.strictObject({
  options: z.array(z.strictObject({ provider, category: AdapterCategorySchema })),
  lastSuccess: UtcDateTimeSchema.nullable(),
  silent: z.boolean(),
  minutes: minutes.nullable(),
  testId: IdSchema.nullable(),
  retry: ConnectorRetrySchema.extend({
    entity: SyncEntitySchema.exclude(["payment", "message"]),
  }).nullable(),
});
export type ConnectorStatus = z.infer<typeof ConnectorStatusSchema>;
export type ConnectorCommand =
  | { action: "monitor"; body: z.infer<typeof ConnectorMonitorSchema> }
  | { action: "probe"; body: z.infer<typeof ConnectorProbeSchema> }
  | { action: "enable"; body: z.infer<typeof ConnectorEnableSchema> }
  | { action: "retry"; body: z.infer<typeof ConnectorRetrySchema> };
