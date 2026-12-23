import { z } from "zod";
import { IdSchema, ModuleIdSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { SemverSchema } from "./control/shared";
import { MessageKeySchema } from "./studio";
import { SyncConflictSchema } from "./sync";

const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const Count = z.int().min(0);

export const EdgeServedModuleSchema = z.strictObject({
  moduleId: ModuleIdSchema,
  offlineLevel: z.literal("L3"),
  referenceDataSyncedAt: UtcDateTimeSchema.nullable(),
  referenceDataItems: Count,
});
export type EdgeServedModule = z.infer<typeof EdgeServedModuleSchema>;

/**
 * Installs and updates through M84. Data at rest is always encrypted (D216 rule 8).
 * This shape contains no person data.
 */
export const EdgeNodeSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    name: NameSchema,
    siteLabel: NameSchema,
    status: z.enum(["enrolling", "active", "degraded", "offline", "retired"]),
    softwareVersion: SemverSchema,
    servedModules: z.array(EdgeServedModuleSchema).max(40),
    encryptionAtRest: z.literal(true),
    lastSeenAt: UtcDateTimeSchema.nullable(),
    enrolledAt: UtcDateTimeSchema.nullable(),
    retiredAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine((node) => unique(node.servedModules.map((module) => module.moduleId)), {
    message: "Served module ids must be unique",
    path: ["servedModules"],
  })
  .refine((node) => (node.enrolledAt !== null) === (node.status !== "enrolling"), {
    message: "enrolledAt is set exactly when the node is enrolled",
    path: ["enrolledAt"],
  })
  .refine((node) => (node.retiredAt !== null) === (node.status === "retired"), {
    message: "retiredAt is set exactly when the node is retired",
    path: ["retiredAt"],
  })
  .refine(
    (node) =>
      node.retiredAt === null ||
      (node.enrolledAt !== null && Date.parse(node.retiredAt) >= Date.parse(node.enrolledAt)),
    { message: "retiredAt must be at or after enrolledAt", path: ["retiredAt"] },
  );
export type EdgeNode = z.infer<typeof EdgeNodeSchema>;

/** Only the end of a code is kept; node keys never appear in any shape and live in OpenBao. */
export const EdgeEnrolmentSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    nodeId: IdSchema,
    requestedByStaffProfileId: IdSchema,
    status: z.enum(["pending", "approved", "rejected", "expired"]),
    codeHint: z.string().regex(/^[A-Z0-9]{4}$/),
    expiresAt: UtcDateTimeSchema,
    approvedByStaffProfileId: IdSchema.nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
    rejectionReason: z.string().trim().min(1).max(300).nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .refine(
    (enrolment) => {
      const lifetime = Date.parse(enrolment.expiresAt) - Date.parse(enrolment.createdAt);
      return lifetime > 0 && lifetime <= 24 * 60 * 60 * 1000;
    },
    { message: "Enrolment expires within 24 hours of creation", path: ["expiresAt"] },
  )
  .refine(
    (enrolment) =>
      (enrolment.approvedByStaffProfileId !== null) ===
      (enrolment.status === "approved" || enrolment.status === "rejected"),
    { message: "Approver is set exactly when decided", path: ["approvedByStaffProfileId"] },
  )
  .refine(
    (enrolment) =>
      (enrolment.decidedAt !== null) ===
      (enrolment.status === "approved" || enrolment.status === "rejected"),
    { message: "decidedAt is set exactly when decided", path: ["decidedAt"] },
  )
  .refine(
    (enrolment) => (enrolment.rejectionReason !== null) === (enrolment.status === "rejected"),
    {
      message: "Rejection reason is set exactly when rejected",
      path: ["rejectionReason"],
    },
  );
export type EdgeEnrolment = z.infer<typeof EdgeEnrolmentSchema>;

/** PII-free health telemetry (M84). */
export const EdgeHealthSchema = z
  .strictObject({
    nodeId: IdSchema,
    reportedAt: UtcDateTimeSchema,
    cpuPercent: z.number().min(0).max(100),
    diskFreePercent: z.number().min(0).max(100),
    outboxPending: Count,
    oldestPendingAt: UtcDateTimeSchema.nullable(),
    lastSyncAt: UtcDateTimeSchema.nullable(),
    syncState: z.enum(["in_sync", "behind", "paused", "failing"]),
    issueKeys: z.array(MessageKeySchema).max(10),
  })
  .refine((health) => (health.oldestPendingAt !== null) === health.outboxPending > 0, {
    message: "oldestPendingAt is set exactly when writes are pending",
    path: ["oldestPendingAt"],
  })
  .refine((health) => unique(health.issueKeys), {
    message: "Issue keys must be unique",
    path: ["issueKeys"],
  });
export type EdgeHealth = z.infer<typeof EdgeHealthSchema>;

/** Extend the common outbox conflict, retaining its resolution and timestamp refinements. */
export const EdgeSyncConflictSchema = SyncConflictSchema.safeExtend({
  nodeId: IdSchema,
  safetyRecord: z.boolean(),
}).refine(
  (conflict) =>
    conflict.resolution !== "keep_client" ||
    (!conflict.safetyRecord && conflict.mergeRule !== "append-only"),
  {
    message: "Edge writes cannot overwrite safety or append-only records",
    path: ["resolution"],
  },
);
export type EdgeSyncConflict = z.infer<typeof EdgeSyncConflictSchema>;

/** A server's name and place, when it is added or renamed (D276). */
export const EdgeNodeInputSchema = z.strictObject({
  name: NameSchema.max(100),
  siteLabel: NameSchema.max(100),
});
export type EdgeNodeInput = z.infer<typeof EdgeNodeInputSchema>;

/** One-time answer only: the joining code is never stored, listed or logged (D276). */
export const EdgeCodeIssuedSchema = z.strictObject({
  nodeId: IdSchema,
  code: z.string().regex(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/),
  expiresAt: UtcDateTimeSchema,
});
export type EdgeCodeIssued = z.infer<typeof EdgeCodeIssuedSchema>;

/** `loseWaiting` accepts that changes still waiting on the server are lost. */
export const EdgeRetireInputSchema = z.strictObject({ loseWaiting: z.boolean() });
export type EdgeRetireInput = z.infer<typeof EdgeRetireInputSchema>;

export const EdgeEnrolmentDecisionSchema = z.discriminatedUnion("decision", [
  z.strictObject({ decision: z.literal("approve") }),
  z.strictObject({ decision: z.literal("reject"), reason: z.string().trim().min(1).max(300) }),
]);
export type EdgeEnrolmentDecision = z.infer<typeof EdgeEnrolmentDecisionSchema>;

export const EdgeConflictResolveInputSchema = z.strictObject({
  resolution: z.enum(["keep_server", "keep_client"]),
});
export type EdgeConflictResolveInput = z.infer<typeof EdgeConflictResolveInputSchema>;
