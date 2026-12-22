import type {
  ExtensionInstall,
  ExtensionReview,
  ExtensionVersion,
  MarketplaceExtension,
} from "../../../contracts/src/extensions";
import { TENANT } from "./ids";
import { MKT_EXTENSION, MKT_INSTALL, MKT_REVIEW, MKT_VERSION } from "./ids-stage7-marketplace";
import { GATE_STAFF } from "./visitors-gate";

const createdAt = "2026-12-16T09:00:00Z";
const publishedAt = "2026-12-17T09:00:00Z";
const decidedAt = "2026-12-18T09:00:00Z";
const requestedAt = "2026-12-19T09:00:00Z";
const approvedAt = "2026-12-20T09:00:00Z";
const installedAt = "2026-12-21T09:00:00Z";
const removedAt = "2026-12-22T09:00:00Z";

export const MKT_EXTENSIONS: readonly MarketplaceExtension[] = [
  {
    id: MKT_EXTENSION.timetable,
    slug: "demo-timetable-widgets",
    kind: "module",
    name: "Demo Timetable Widgets",
    publisher: "Demo Studio",
    summary: "Widgets for displaying institution schedules.",
    status: "listed",
    createdAt,
  },
  {
    id: MKT_EXTENSION.library,
    slug: "demo-library-labels",
    kind: "module",
    name: "Demo Library Labels",
    publisher: "Demo Studio",
    summary: "Templates for institution library labels.",
    status: "listed",
    createdAt,
  },
  {
    id: MKT_EXTENSION.withdrawn,
    slug: "demo-notice-layouts",
    kind: "module",
    name: "Demo Notice Layouts",
    publisher: "Demo Studio",
    summary: "Layouts for institution notices.",
    status: "withdrawn",
    createdAt,
  },
  {
    id: MKT_EXTENSION.theme,
    slug: "demo-calm-theme",
    kind: "theme",
    name: "Demo Calm Theme",
    publisher: "Demo Studio",
    summary: "A calm colour palette and layout theme.",
    status: "listed",
    createdAt,
  },
  {
    id: MKT_EXTENSION.language,
    slug: "demo-marathi-pack",
    kind: "language_pack",
    name: "Demo Marathi Pack",
    publisher: "Demo Language Works",
    summary: "A sample Marathi interface language pack.",
    status: "listed",
    createdAt,
  },
];

const versionDefaults = {
  version: "1.0.0",
  sha256: "a".repeat(64),
  signature: {
    algorithm: "ed25519" as const,
    keyId: "demo-signing-key-1",
    value: "A".repeat(86) + "==",
  },
  minPlatformVersion: "7.0.0",
  publishedAt,
  locales: [],
};

const institutionPermission = {
  permission: "m01.institution.read",
  reason: "Use institution settings in the layout.",
};

export const MKT_VERSIONS: readonly ExtensionVersion[] = [
  {
    ...versionDefaults,
    id: MKT_VERSION.timetable,
    extensionId: MKT_EXTENSION.timetable,
    packageFileId: "fil-m76-timetable-v1",
    kind: "module",
    permissions: [institutionPermission],
    apiScopes: ["m01.institution.read"],
  },
  {
    ...versionDefaults,
    id: MKT_VERSION.timetableUpdate,
    extensionId: MKT_EXTENSION.timetable,
    packageFileId: "fil-m76-timetable-v2",
    version: "1.1.0",
    publishedAt: requestedAt,
    kind: "module",
    permissions: [
      institutionPermission,
      { permission: "m05.plan.read", reason: "Show widgets available on the active plan." },
    ],
    apiScopes: ["m01.institution.read", "m05.plan.read"],
  },
  {
    ...versionDefaults,
    id: MKT_VERSION.library,
    extensionId: MKT_EXTENSION.library,
    packageFileId: "fil-m76-library-v1",
    kind: "module",
    permissions: [institutionPermission],
    apiScopes: [],
  },
  {
    ...versionDefaults,
    id: MKT_VERSION.withdrawn,
    extensionId: MKT_EXTENSION.withdrawn,
    packageFileId: "fil-m76-withdrawn-v1",
    kind: "module",
    permissions: [institutionPermission],
    apiScopes: [],
  },
  {
    ...versionDefaults,
    id: MKT_VERSION.theme,
    extensionId: MKT_EXTENSION.theme,
    packageFileId: "fil-m76-theme-v1",
    kind: "theme",
    permissions: [],
    apiScopes: [],
  },
  {
    ...versionDefaults,
    id: MKT_VERSION.language,
    extensionId: MKT_EXTENSION.language,
    packageFileId: "fil-m76-language-v1",
    kind: "language_pack",
    permissions: [],
    apiScopes: [],
    locales: ["mr-IN"],
  },
];

const passedChecks = {
  signatureValid: true,
  malwareScanClean: true,
  permissionsJustified: true,
  accessible: true,
};

const reviewDefaults = {
  status: "approved" as const,
  checks: passedChecks,
  reviewerId: "demo-reviewer-1",
  notes: null,
  decidedAt,
};

export const MKT_REVIEWS: readonly ExtensionReview[] = [
  { ...reviewDefaults, id: MKT_REVIEW.timetable, versionId: MKT_VERSION.timetable },
  {
    ...reviewDefaults,
    id: MKT_REVIEW.timetableUpdate,
    versionId: MKT_VERSION.timetableUpdate,
    status: "pending",
    checks: {
      signatureValid: false,
      malwareScanClean: false,
      permissionsJustified: false,
      accessible: false,
    },
    reviewerId: null,
    decidedAt: null,
  },
  { ...reviewDefaults, id: MKT_REVIEW.library, versionId: MKT_VERSION.library },
  {
    ...reviewDefaults,
    id: MKT_REVIEW.withdrawn,
    versionId: MKT_VERSION.withdrawn,
    status: "changes_requested",
    checks: { ...passedChecks, permissionsJustified: false },
    notes: "Please clarify why institution settings are required.",
  },
  { ...reviewDefaults, id: MKT_REVIEW.theme, versionId: MKT_VERSION.theme },
  { ...reviewDefaults, id: MKT_REVIEW.language, versionId: MKT_VERSION.language },
];

const installDefaults = {
  grantedPermissions: [],
  approvedByStaffProfileId: null,
  approvedAt: null,
  installedAt: null,
  removedAt: null,
  rejectionReason: null,
  createdAt: requestedAt,
};

export const MKT_INSTALLS: readonly ExtensionInstall[] = [
  {
    ...installDefaults,
    id: MKT_INSTALL.rvInstalled,
    tenantId: TENANT.riverside,
    extensionId: MKT_EXTENSION.timetable,
    versionId: MKT_VERSION.timetable,
    status: "installed",
    grantedPermissions: ["m01.institution.read"],
    requestedByStaffProfileId: GATE_STAFF.rv,
    approvedByStaffProfileId: GATE_STAFF.rvLead,
    approvedAt,
    installedAt,
  },
  {
    ...installDefaults,
    id: MKT_INSTALL.rvRequested,
    tenantId: TENANT.riverside,
    extensionId: MKT_EXTENSION.library,
    versionId: MKT_VERSION.library,
    status: "requested",
    requestedByStaffProfileId: GATE_STAFF.rv,
  },
  {
    ...installDefaults,
    id: MKT_INSTALL.ls,
    tenantId: TENANT.littleSteps,
    extensionId: MKT_EXTENSION.language,
    versionId: MKT_VERSION.language,
    status: "installed",
    requestedByStaffProfileId: GATE_STAFF.ls,
    approvedByStaffProfileId: GATE_STAFF.ls,
    approvedAt,
    installedAt,
  },
  {
    ...installDefaults,
    id: MKT_INSTALL.nb,
    tenantId: TENANT.northbridge,
    extensionId: MKT_EXTENSION.theme,
    versionId: MKT_VERSION.theme,
    status: "approved",
    requestedByStaffProfileId: GATE_STAFF.nb,
    approvedByStaffProfileId: GATE_STAFF.nb,
    approvedAt,
  },
  {
    ...installDefaults,
    id: MKT_INSTALL.ax,
    tenantId: TENANT.apex,
    extensionId: MKT_EXTENSION.withdrawn,
    versionId: MKT_VERSION.withdrawn,
    status: "rejected",
    requestedByStaffProfileId: GATE_STAFF.ax,
    rejectionReason: "The requested version has outstanding review changes.",
  },
  {
    ...installDefaults,
    id: MKT_INSTALL.hm,
    tenantId: TENANT.harmony,
    extensionId: MKT_EXTENSION.library,
    versionId: MKT_VERSION.library,
    status: "removed",
    grantedPermissions: ["m01.institution.read"],
    requestedByStaffProfileId: GATE_STAFF.hm,
    approvedByStaffProfileId: GATE_STAFF.hm,
    approvedAt,
    installedAt,
    removedAt,
  },
];
