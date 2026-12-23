import {
  ExtensionApprovalInputSchema,
  ExtensionInstallSchema,
  ExtensionRejectionInputSchema,
  ExtensionRequestInputSchema,
  type ExtensionInstall,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { onlineWrite, ownRow, replaceRow, type OnlineWrite } from "./online-write";
import { newId } from "./write";

/** M76 asking for, approving, installing and removing an extension (NEX-767, D272). */
const INSTALL = { module: "M76", permission: "m76.extensions.install" } as const;
const APPROVE = { module: "M76", permission: "m76.extensions.approve" } as const;

/** The version, while its extension is offered and this very version passed its review. */
function offered(versionId: string) {
  const version = mockDb.extensionVersions.find((row) => row.id === versionId);
  const listed = mockDb.marketplaceExtensions.some(
    (row) => row.id === version?.extensionId && row.status === "listed",
  );
  const passed = mockDb.extensionReviews.some(
    (row) => row.versionId === versionId && row.status === "approved",
  );
  return listed && passed ? version : undefined;
}

/** The tenant's own install in one of the states the step starts from: 404, then 409. */
function current({ viewer, id }: OnlineWrite, from: readonly ExtensionInstall["status"][]) {
  const row = ownRow(mockDb.extensionInstalls, viewer, id);
  if (!from.includes(row.status)) throw new ApiFailure("conflict");
  return row;
}

function change(old: ExtensionInstall, values: Partial<ExtensionInstall>) {
  const row = ExtensionInstallSchema.parse({ ...old, ...values });
  return {
    row,
    targetType: "extensionInstall",
    fields: Object.keys(values),
    apply: () => {
      mockDb.extensionInstalls = replaceRow(mockDb.extensionInstalls, row);
    },
  };
}

export const m76WriteHandlers = [
  onlineWrite("post", "/extension-installs", INSTALL, ({ viewer, staffId, now, input }) => {
    const version = offered(input(ExtensionRequestInputSchema).versionId);
    // One answer for an unknown, withdrawn or unreviewed version: a tenant learns nothing about it.
    if (!version) throw new ApiFailure("not_found");
    const open = mockDb.extensionInstalls.some(
      (row) =>
        row.tenantId === viewer.tenantId &&
        row.extensionId === version.extensionId &&
        row.status !== "rejected" &&
        row.status !== "removed",
    );
    if (open) throw new ApiFailure("conflict");
    const row = ExtensionInstallSchema.parse({
      id: newId("extension-install"),
      tenantId: viewer.tenantId,
      extensionId: version.extensionId,
      versionId: version.id,
      status: "requested",
      grantedPermissions: [],
      requestedByStaffProfileId: staffId,
      approvedByStaffProfileId: null,
      approvedAt: null,
      installedAt: null,
      removedAt: null,
      rejectionReason: null,
      createdAt: now,
    });
    return {
      row,
      status: 201,
      targetType: "extensionInstall",
      fields: ["versionId", "status"],
      apply: () => {
        mockDb.extensionInstalls.push(row);
      },
    };
  }),
  onlineWrite("post", "/extension-installs/:id/approve", APPROVE, (ctx) => {
    const { grantedPermissions } = ctx.input(ExtensionApprovalInputSchema);
    const old = current(ctx, ["requested"]);
    const version = offered(old.versionId);
    if (!version) throw new ApiFailure("conflict");
    const declared = new Set(version.permissions.map(({ permission }) => permission));
    if (!grantedPermissions.every((code) => declared.has(code) && ctx.viewer.permissions.has(code)))
      throw new ApiFailure("invalid_request", [
        { path: "grantedPermissions", message: "Invalid value" },
      ]);
    return change(old, {
      status: "approved",
      grantedPermissions,
      approvedByStaffProfileId: ctx.staffId,
      approvedAt: ctx.now,
    });
  }),
  onlineWrite("post", "/extension-installs/:id/reject", APPROVE, (ctx) => {
    const { reason } = ctx.input(ExtensionRejectionInputSchema);
    return change(current(ctx, ["requested", "approved"]), {
      status: "rejected",
      grantedPermissions: [],
      approvedByStaffProfileId: null,
      approvedAt: null,
      rejectionReason: reason,
    });
  }),
  onlineWrite("post", "/extension-installs/:id/install", INSTALL, (ctx) => {
    const old = current(ctx, ["approved"]);
    if (!offered(old.versionId)) throw new ApiFailure("conflict");
    return change(old, { status: "installed", installedAt: ctx.now });
  }),
  // No look at the marketplace here: what is installed can always be removed.
  onlineWrite("post", "/extension-installs/:id/remove", INSTALL, (ctx) =>
    change(current(ctx, ["installed"]), {
      status: "removed",
      grantedPermissions: [],
      removedAt: ctx.now,
    }),
  ),
];
