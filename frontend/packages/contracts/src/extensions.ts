import { z } from "zod";
import { IdSchema, LocaleSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { SemverSchema } from "./control/shared";
import { FileIdSchema } from "./health";
import { ApiScopeSchema } from "./integrations";
import { PermissionCodeSchema } from "./rbac";

const trimmed = (max: number) => z.string().trim().min(1).max(max);
const unique = (values: readonly unknown[]) => new Set(values).size === values.length;
const issue = (ctx: z.RefinementCtx, path: string, message: string) =>
  ctx.addIssue({ code: "custom", path: [path], message });
const allowedCode = (code: string) => !/sealed|secret/.test(code);

export const ExtensionKindSchema = z.enum(["module", "theme", "language_pack"]);
export type ExtensionKind = z.infer<typeof ExtensionKindSchema>;

export const MarketplaceExtensionSchema = z.strictObject({
  id: IdSchema,
  slug: z.string().regex(/^[a-z][a-z0-9-]{2,63}$/),
  kind: ExtensionKindSchema,
  name: NameSchema,
  publisher: NameSchema,
  summary: trimmed(500),
  status: z.enum(["listed", "unlisted", "withdrawn"]),
  createdAt: UtcDateTimeSchema,
});
export type MarketplaceExtension = z.infer<typeof MarketplaceExtensionSchema>;

export const ExtensionPermissionSchema = z.strictObject({
  permission: PermissionCodeSchema.refine(allowedCode, "Sealed data and secrets are forbidden"),
  reason: trimmed(300),
});
export type ExtensionPermission = z.infer<typeof ExtensionPermissionSchema>;

export const ExtensionSignatureSchema = z.strictObject({
  algorithm: z.literal("ed25519"),
  keyId: IdSchema,
  value: z.base64().min(64).max(200),
});
export type ExtensionSignature = z.infer<typeof ExtensionSignatureSchema>;

/** Signed with the Stage 2 signing service. Sealed data and secrets are never declarable (D216). */
export const ExtensionVersionSchema = z
  .strictObject({
    id: IdSchema,
    extensionId: IdSchema,
    version: SemverSchema,
    packageFileId: FileIdSchema,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    signature: ExtensionSignatureSchema,
    permissions: z.array(ExtensionPermissionSchema).max(50),
    apiScopes: z
      .array(ApiScopeSchema.refine(allowedCode, "Sealed data and secrets are forbidden"))
      .max(50),
    locales: z.array(LocaleSchema).max(20),
    kind: ExtensionKindSchema,
    minPlatformVersion: SemverSchema,
    publishedAt: UtcDateTimeSchema,
  })
  .superRefine((version, ctx) => {
    if (!unique(version.permissions.map((entry) => entry.permission))) {
      issue(ctx, "permissions", "Permissions must be unique");
    }
    if (!unique(version.apiScopes)) issue(ctx, "apiScopes", "API scopes must be unique");
    if (!unique(version.locales)) issue(ctx, "locales", "Locales must be unique");
    if ((version.kind === "language_pack") !== version.locales.length > 0) {
      issue(ctx, "locales", "Locales are required iff language pack");
    }
    if (version.kind === "theme" && version.permissions.length > 0) {
      issue(ctx, "permissions", "Themes cannot declare permissions");
    }
    if (version.kind === "theme" && version.apiScopes.length > 0) {
      issue(ctx, "apiScopes", "Themes cannot declare API scopes");
    }
  });
export type ExtensionVersion = z.infer<typeof ExtensionVersionSchema>;

export const ExtensionReviewChecksSchema = z.strictObject({
  signatureValid: z.boolean(),
  malwareScanClean: z.boolean(),
  permissionsJustified: z.boolean(),
  accessible: z.boolean(),
});
export type ExtensionReviewChecks = z.infer<typeof ExtensionReviewChecksSchema>;

export const ExtensionReviewSchema = z
  .strictObject({
    id: IdSchema,
    versionId: IdSchema,
    status: z.enum(["pending", "approved", "rejected", "changes_requested"]),
    checks: ExtensionReviewChecksSchema,
    reviewerId: IdSchema.nullable(),
    notes: trimmed(2000).nullable(),
    decidedAt: UtcDateTimeSchema.nullable(),
  })
  .superRefine((review, ctx) => {
    const decided = review.status !== "pending";
    if (decided !== (review.reviewerId !== null) || decided !== (review.decidedAt !== null)) {
      issue(ctx, "decidedAt", "Reviewer and decidedAt are set iff decided");
    }
    if (review.status === "approved" && !Object.values(review.checks).every(Boolean)) {
      issue(ctx, "checks", "Approval requires all checks to pass");
    }
    if (
      (review.status === "rejected" || review.status === "changes_requested") &&
      review.notes === null
    ) {
      issue(ctx, "notes", "Rejections and requested changes require notes");
    }
  });
export type ExtensionReview = z.infer<typeof ExtensionReviewSchema>;

/**
 * An institution admin approves the install (D216). The server checks that grants
 * are a subset of declared permissions. Sealed data and secrets are forbidden;
 * removal is always possible.
 */
export const ExtensionInstallSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    extensionId: IdSchema,
    versionId: IdSchema,
    status: z.enum(["requested", "approved", "installed", "rejected", "removed"]),
    grantedPermissions: z
      .array(PermissionCodeSchema.refine(allowedCode, "Sealed data and secrets are forbidden"))
      .max(50),
    requestedByStaffProfileId: IdSchema,
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    installedAt: UtcDateTimeSchema.nullable(),
    removedAt: UtcDateTimeSchema.nullable(),
    rejectionReason: trimmed(300).nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((install, ctx) => {
    const { status, approvedByStaffProfileId, approvedAt, installedAt, removedAt } = install;
    if (!unique(install.grantedPermissions)) {
      issue(ctx, "grantedPermissions", "Granted permissions must be unique");
    }
    const approved = status === "approved" || status === "installed" || status === "removed";
    if (approved !== (approvedByStaffProfileId !== null) || approved !== (approvedAt !== null)) {
      issue(
        ctx,
        "approvedAt",
        "Approver and approvedAt are set iff approved, installed or removed",
      );
    }
    if ((status === "installed" || status === "removed") !== (installedAt !== null)) {
      issue(ctx, "installedAt", "installedAt is set iff installed or removed");
    }
    if ((status === "removed") !== (removedAt !== null)) {
      issue(ctx, "removedAt", "removedAt is set iff removed");
    }
    if (
      removedAt !== null &&
      installedAt !== null &&
      Date.parse(removedAt) < Date.parse(installedAt)
    ) {
      issue(ctx, "removedAt", "removedAt is before installedAt");
    }
    if ((status === "rejected") !== (install.rejectionReason !== null)) {
      issue(ctx, "rejectionReason", "Rejection reason is set iff rejected");
    }
  });
export type ExtensionInstall = z.infer<typeof ExtensionInstallSchema>;

/** Asks for one reviewed version; who asks, and when, comes from the server (D272). */
export const ExtensionRequestInputSchema = z.strictObject({ versionId: IdSchema });
export type ExtensionRequestInput = z.infer<typeof ExtensionRequestInputSchema>;

/** The rights the approver ticked. The server refuses one the version did not declare or the approver lacks. */
export const ExtensionApprovalInputSchema = z.strictObject({
  grantedPermissions: z
    .array(PermissionCodeSchema.refine(allowedCode, "Sealed data and secrets are forbidden"))
    .max(50)
    .refine(unique, "Granted permissions must be unique"),
});
export type ExtensionApprovalInput = z.infer<typeof ExtensionApprovalInputSchema>;

export const ExtensionRejectionInputSchema = z.strictObject({ reason: trimmed(300) });
export type ExtensionRejectionInput = z.infer<typeof ExtensionRejectionInputSchema>;

/** An extension this institution may open: what everyone who may see the marketplace may know of an install (D295). */
export const InstalledExtensionSchema = z.strictObject({ id: IdSchema, extensionId: IdSchema });
export type InstalledExtension = z.infer<typeof InstalledExtensionSchema>;

/** Where the closed frame of an installed extension is, until its address runs out. Only ever a path of our own API. */
export const ExtensionFrameSchema = z.strictObject({
  url: z.string().regex(/^\/api\/v1\/extension-frames\/[A-Za-z0-9._=-]+\/$/),
  expiresAt: UtcDateTimeSchema,
});
export type ExtensionFrame = z.infer<typeof ExtensionFrameSchema>;
