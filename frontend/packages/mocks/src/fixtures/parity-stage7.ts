import * as C from "@nexus/contracts";
import type { z } from "zod";
import * as F from "./index";

const issuedAt = "2026-12-20T09:00:00Z";
const secret = "x".repeat(40);

/** Stage 7 answers of the campus API with demo rows (NEX-705). The trust centre's own rows come from the control app. */
export const STAGE7_CONTRACTS: readonly (readonly [string, z.ZodType, readonly unknown[]])[] = [
  // M73
  ["GroupKpiValue", C.GroupKpiValueSchema, F.GROUP_KPI_VALUES],
  ["SharedCatalogueItem", C.SharedCatalogueItemSchema, F.GROUP_CATALOGUE_ITEMS],
  ["CatalogueAdoption", C.CatalogueAdoptionSchema, F.CATALOGUE_ADOPTIONS],
  ["InheritedSetting", C.InheritedSettingSchema, F.GROUP_SETTINGS],
  ["SettingOverride", C.SettingOverrideSchema, F.SETTING_OVERRIDES],
  ["FranchiseAgreement", C.FranchiseAgreementSchema, F.FRANCHISE_AGREEMENTS],
  ["RoyaltyStatement", C.RoyaltyStatementSchema, F.ROYALTY_STATEMENTS],
  [
    "ComparisonSuggestion",
    C.ComparisonSuggestionSchema,
    [
      {
        id: "cmp-1",
        tenantId: "ten-rv",
        groupId: "grp-rv",
        kpiCodes: ["enrolment"],
        institutionIds: ["ins-1", "ins-2"],
        periodFrom: "2026-09-01",
        periodTo: "2026-11-30",
        summary: "Enrolment grew in both schools.",
        reasons: ["Only approved figures were compared"],
        decision: "pending",
        decidedByStaffProfileId: null,
        decidedAt: null,
        createdAt: issuedAt,
      },
    ],
  ],
  // M74
  ["Dataset", C.DatasetSchema, F.BI_DATASETS],
  ["ReportDefinition", C.ReportDefinitionSchema, F.BI_REPORT_DEFINITIONS],
  ["ReportRun", C.ReportRunSchema, F.BI_REPORT_RUNS],
  ["ReportSchedule", C.ReportScheduleSchema, F.BI_REPORT_SCHEDULES],
  ["Dashboard", C.DashboardSchema, F.BI_DASHBOARDS],
  ["NlReportDraft", C.NlReportDraftSchema, F.BI_NL_REPORT_DRAFTS],
  [
    "ReportResult",
    C.ReportResultSchema,
    F.BI_REPORT_RUNS.filter((run) => run.status === "succeeded" && run.format === "screen")
      .slice(0, 1)
      .map((run) => ({
        run: { ...run, rowCount: 1 },
        columns: [{ field: "date", type: "date", fn: null }],
        rows: [["2026-12-01"]],
      })),
  ],
  // M75
  ["ApiClient", C.ApiClientSchema, F.HUB_API_CLIENTS],
  [
    "ApiClientSecretIssued",
    C.ApiClientSecretIssuedSchema,
    [{ clientId: F.HUB_API_CLIENTS[0]?.clientId, secret, issuedAt }],
  ],
  ["WebhookSubscription", C.WebhookSubscriptionSchema, F.HUB_WEBHOOKS],
  ["WebhookSecretIssued", C.WebhookSecretIssuedSchema, [{ id: "hwh-1", secret, issuedAt }]],
  ["WebhookDelivery", C.WebhookDeliverySchema, F.HUB_DELIVERIES],
  ["IntegrationConnection", C.IntegrationConnectionSchema, F.HUB_CONNECTIONS],
  ["SyncJob", C.SyncJobSchema, F.HUB_SYNC_JOBS],
  ["MappingSet", C.MappingSetSchema, F.HUB_MAPPING_SETS],
  ["MappingSuggestion", C.MappingSuggestionSchema, F.HUB_MAPPING_SUGGESTIONS],
  // M76
  ["MarketplaceExtension", C.MarketplaceExtensionSchema, F.MKT_EXTENSIONS],
  ["ExtensionVersion", C.ExtensionVersionSchema, F.MKT_VERSIONS],
  ["ExtensionReview", C.ExtensionReviewSchema, F.MKT_REVIEWS],
  ["ExtensionInstall", C.ExtensionInstallSchema, F.MKT_INSTALLS],
  ["InstalledExtension", C.InstalledExtensionSchema, [{ id: "mei-1", extensionId: "mex-1" }]],
  [
    "ExtensionFrame",
    C.ExtensionFrameSchema,
    [{ url: "/api/v1/extension-frames/x.y/", expiresAt: issuedAt }],
  ],
  // M78
  ["Site", C.Website.SiteSchema, F.WEB_SITES],
  ["SitePage", C.Website.PageSchema, F.WEB_PAGES],
  ["PageDraftSuggestion", C.Website.PageDraftSuggestionSchema, F.WEB_PAGE_DRAFTS],
  // M77
  ["MobileAppProfile", C.MobileAppProfileSchema, F.APP_PROFILES],
  ["MobileAppSigningKeyRef", C.MobileAppSigningKeyRefSchema, F.APP_KEYS],
  ["MobileAppBuild", C.MobileAppBuildSchema, F.APP_BUILDS],
  ["MobileAppStoreListing", C.MobileAppStoreListingSchema, F.APP_LISTINGS],
  ["MobileAppRelease", C.MobileAppReleaseSchema, F.APP_RELEASES],
  // M79
  ["EdgeNode", C.EdgeNodeSchema, F.EDGE_NODES],
  ["EdgeEnrolment", C.EdgeEnrolmentSchema, F.EDGE_ENROLMENTS],
  [
    "EdgeCodeIssued",
    C.EdgeCodeIssuedSchema,
    [{ nodeId: "edg-1", code: "ABCD-EFGH-JKLM-NPQR", expiresAt: issuedAt }],
  ],
  ["EdgeHealth", C.EdgeHealthSchema, F.EDGE_HEALTH],
  ["EdgeSyncConflict", C.EdgeSyncConflictSchema, F.EDGE_CONFLICTS],
  // M92
  ["CameraRecorder", C.CameraRecorderSchema, F.CAMERA_RECORDERS],
  ["Camera", C.CameraSchema, F.CAMERAS],
  ["CameraProblem", C.CameraProblemSchema, F.CAMERA_PROBLEMS],
  ["CameraClassroomRule", C.CameraClassroomRuleSchema, F.CAMERA_CLASSROOM_RULES],
  ["CameraViewer", C.CameraViewerSchema, F.CAMERA_VIEWERS],
  ["CameraViewing", C.CameraViewingSchema, F.CAMERA_VIEWINGS],
  [
    "CameraIncident",
    C.CameraIncidentSchema,
    [
      {
        id: "rep-1",
        kind: "bus_sos",
        at: "2026-12-16T07:00:00Z",
        placeName: "River road",
        vehiclePlate: "AB 12",
        cameras: [
          {
            id: "cam-1",
            name: "Bus door",
            channel: 1,
            active: true,
            recorderName: "Bus recorder",
            clock: "changed",
            clockOffsetSeconds: -95,
            problems: ["offline"],
            check: {
              result: "not_found",
              checkedByName: "Helen Carter",
              checkedAt: "2026-12-17T07:00:00Z",
            },
          },
        ],
      },
    ],
  ],
  [
    "CameraIncidentCheck",
    C.CameraIncidentCheckSchema,
    [
      {
        id: "cic-1",
        tenantId: "ten-1",
        institutionId: "ins-1",
        campusId: "cmp-1",
        incidentKind: "gate_refusal",
        incidentId: "vp-1",
        cameraId: "cam-1",
        result: "found",
        staffProfileId: "rp-1",
        checkedAt: "2026-12-17T07:00:00Z",
      },
    ],
  ],
  [
    "CameraPlaces",
    C.CameraPlacesSchema,
    [
      {
        campuses: [{ id: "cmp-1", name: "North" }],
        rooms: [
          { id: "rom-1", name: "Room 1", institutionId: "ins-1", campusId: null, usable: true },
        ],
        vehicles: [{ id: "veh-1", plate: "AB 12", usable: false }],
      },
    ],
  ],
  // M80
  ["IotDevice", C.IotDeviceSchema, F.IOT_DEVICES],
  ["IotDeviceIdentity", C.IotDeviceIdentitySchema, F.IOT_IDENTITIES],
  ["IotReading", C.IotReadingSchema, F.IOT_READINGS],
  ["IotAccessEvent", C.IotAccessEventSchema, F.IOT_EVENTS],
  ["IotEnergyMeter", C.IotEnergyMeterSchema, F.IOT_METERS],
  ["IotEnergySuggestion", C.IotEnergySuggestionSchema, F.IOT_SUGGESTIONS],
  ["IotEdgeNodeOption", C.IotEdgeNodeOptionSchema, [{ id: "edg-1", name: "Gate" }]],
  // M81
  ["EsgResourceRecord", C.EsgResourceRecordSchema, F.ESG_FX_RECORDS],
  ["EsgEmissionFactor", C.EsgEmissionFactorSchema, F.ESG_FX_FACTORS],
  ["EsgCarbonReport", C.EsgCarbonReportSchema, F.ESG_FX_REPORTS],
  ["EsgReportDraftSuggestion", C.EsgReportDraftSuggestionSchema, F.ESG_FX_DRAFTS],
  // M82
  ["DataResidencyReport", C.Trust.DataResidencyReportSchema, F.TRUST_RESIDENCY_REPORTS],
];
