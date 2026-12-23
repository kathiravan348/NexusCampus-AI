import { z } from "zod";
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateSchema,
  NameSchema,
  RegionSchema,
  UtcDateTimeSchema,
} from "./common";
import { FileIdSchema } from "./health";

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });

export const ServiceComponentCodeSchema = z.string().regex(/^[a-z][a-z0-9_]{2,63}$/);
export type ServiceComponentCode = z.infer<typeof ServiceComponentCodeSchema>;

export const ServiceStateSchema = z.enum([
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
]);
export type ServiceState = z.infer<typeof ServiceStateSchema>;

export const ServiceComponentSchema = z.strictObject({
  code: ServiceComponentCodeSchema,
  nameKey: z.string().regex(/^[a-z][a-zA-Z0-9.]{2,127}$/),
  region: RegionSchema,
  status: ServiceStateSchema,
});
export type ServiceComponent = z.infer<typeof ServiceComponentSchema>;

/** Public institutional content only. No tenant ID, tenant name or personal data (D216 rule 10). */
export const ServiceStatusSchema = z.strictObject({
  generatedAt: UtcDateTimeSchema,
  overall: ServiceStateSchema,
  components: z
    .array(ServiceComponentSchema)
    .min(1)
    .max(50)
    .refine((rows) => unique(rows.map((row) => row.code)), "Component codes must be unique"),
});
export type ServiceStatus = z.infer<typeof ServiceStatusSchema>;

export const StatusIncidentStateSchema = z.enum([
  "investigating",
  "identified",
  "monitoring",
  "resolved",
]);
export type StatusIncidentState = z.infer<typeof StatusIncidentStateSchema>;

export const StatusIncidentUpdateSchema = z.strictObject({
  at: UtcDateTimeSchema,
  status: StatusIncidentStateSchema,
  message: z.string().trim().min(1).max(1000),
});
export type StatusIncidentUpdate = z.infer<typeof StatusIncidentUpdateSchema>;

const incidentShape = z.strictObject({
  id: IdSchema,
  title: NameSchema,
  impact: z.enum(["minor", "major", "critical", "maintenance"]),
  componentCodes: z.array(ServiceComponentCodeSchema).min(1).max(50).refine(unique),
  status: StatusIncidentStateSchema,
  startedAt: UtcDateTimeSchema,
  resolvedAt: UtcDateTimeSchema.nullable(),
  updates: z.array(StatusIncidentUpdateSchema).min(1).max(100),
});

/** Platform-wide incidents carry no tenant data. */
export const StatusIncidentSchema = incidentShape.superRefine(
  ({ status, startedAt, resolvedAt, updates }, ctx) => {
    if ((status === "resolved") !== (resolvedAt !== null)) {
      issue(ctx, "resolvedAt", "Only resolved incidents require a resolution time");
    }
    if (resolvedAt !== null && Date.parse(resolvedAt) < Date.parse(startedAt)) {
      issue(ctx, "resolvedAt", "Resolution cannot precede the start");
    }
    let previous = -Infinity;
    for (const update of updates) {
      const current = Date.parse(update.at);
      if (current < previous) {
        issue(ctx, "updates", "Updates must be chronological");
        break;
      }
      previous = current;
    }
    if (updates.at(-1)?.status !== status) {
      issue(ctx, "updates", "Last update must match the incident status");
    }
  },
);
export type StatusIncident = z.infer<typeof StatusIncidentSchema>;

const certificationShape = z.strictObject({
  id: IdSchema,
  standard: z.enum(["iso_27001", "iso_27701", "soc2_type2", "gdpr", "dpdp", "other"]),
  name: NameSchema,
  issuer: NameSchema,
  status: z.enum(["planned", "in_progress", "certified", "expired"]),
  validFrom: IsoDateSchema.nullable(),
  validUntil: IsoDateSchema.nullable(),
  reportFileId: FileIdSchema.nullable(),
  reportAccess: z.enum(["public", "nda", "none"]),
});

/** E-2 certifications are Owner items. This lists their state without claiming certification. */
export const CertificationSchema = certificationShape.superRefine(
  ({ status, validFrom, validUntil, reportFileId, reportAccess }, ctx) => {
    const dated = status === "certified" || status === "expired";
    if (dated !== (validFrom !== null)) {
      issue(ctx, "validFrom", "Start date required only for certified or expired records");
    }
    if (dated !== (validUntil !== null) || (validFrom && validUntil && validUntil <= validFrom)) {
      issue(ctx, "validUntil", "Certified or expired records require a later end date");
    }
    if (reportFileId !== null && status !== "certified") {
      issue(ctx, "reportFileId", "Only certified records may have reports");
    }
    if ((reportAccess === "none") !== (reportFileId === null)) {
      issue(ctx, "reportAccess", "Access must match report availability");
    }
  },
);
export type Certification = z.infer<typeof CertificationSchema>;

/** Use provider-neutral descriptions (D216 rule 6). List learner_record only for providers storing learner records. */
export const SubProcessorSchema = z
  .strictObject({
    id: IdSchema,
    name: NameSchema,
    purpose: z.string().trim().min(1).max(300),
    dataCategories: z
      .array(z.enum(["account", "usage", "learner_record", "contact", "billing", "logs"]))
      .min(1)
      .max(20)
      .refine(unique),
    countries: z.array(CountryCodeSchema).min(1).max(20).refine(unique),
    regions: z.array(RegionSchema).min(1).max(5).refine(unique),
    since: IsoDateSchema,
    until: IsoDateSchema.nullable(),
  })
  .refine(({ since, until }) => until === null || until > since, {
    path: ["until"],
    message: "End date must follow start date",
  });
export type SubProcessor = z.infer<typeof SubProcessorSchema>;

export const ResidencyStoreSchema = z.strictObject({
  kind: z.enum(["database", "object_storage", "backup", "search", "cache", "logs"]),
  region: RegionSchema,
  country: CountryCodeSchema,
  encryptedAtRest: z.literal(true),
});
export type ResidencyStore = z.infer<typeof ResidencyStoreSchema>;

/** Only this tenant's admins may read this report (D216 rule 10, V-1). Never publish it on a public page. */
export const DataResidencyReportSchema = z
  .strictObject({
    tenantId: IdSchema,
    homeRegion: RegionSchema,
    generatedAt: UtcDateTimeSchema,
    stores: z
      .array(ResidencyStoreSchema)
      .min(1)
      .max(30)
      .refine(
        (stores) => unique(stores.map(({ kind, region }) => `${kind}:${region}`)),
        "Store kind and region pairs must be unique",
      ),
    outsideHomeRegion: z.boolean(),
    subProcessorIds: z.array(IdSchema).max(100).refine(unique),
    reportFileId: FileIdSchema.nullable(),
  })
  .refine(
    ({ stores, homeRegion, outsideHomeRegion }) =>
      outsideHomeRegion === stores.some((store) => store.region !== homeRegion),
    { path: ["outsideHomeRegion"], message: "Flag must match store regions" },
  );
export type DataResidencyReport = z.infer<typeof DataResidencyReportSchema>;

/** What platform staff may change on the public trust centre (D269). Never name an institution or a person. */
export const ServiceStateInputSchema = z.strictObject({ status: ServiceStateSchema });
export type ServiceStateInput = z.infer<typeof ServiceStateInputSchema>;

export const StatusIncidentInputSchema = incidentShape
  .pick({
    title: true,
    impact: true,
    componentCodes: true,
  })
  .extend({ message: StatusIncidentUpdateSchema.shape.message });
export type StatusIncidentInput = z.infer<typeof StatusIncidentInputSchema>;

export const StatusIncidentUpdateInputSchema = StatusIncidentUpdateSchema.omit({ at: true });
export type StatusIncidentUpdateInput = z.infer<typeof StatusIncidentUpdateInputSchema>;

/** The report file is not named here: only whether an existing one is shared, and with whom. */
export const CertificationInputSchema = certificationShape.omit({ id: true, reportFileId: true });
export type CertificationInput = z.infer<typeof CertificationInputSchema>;

const WORST_LAST: readonly ServiceState[] = [
  "operational",
  "maintenance",
  "degraded",
  "partial_outage",
  "major_outage",
];

/** The overall state is always the worst part's. */
export const overallState = (components: readonly Pick<ServiceComponent, "status">[]) =>
  WORST_LAST[Math.max(0, ...components.map(({ status }) => WORST_LAST.indexOf(status)))]!;
