import * as F from "./index";

/** Stage 7 demo rows for the backend seed (NEX-705, NEX-706). The server defines `biDatasets`; the control app has M82. */
export function stage7Fixtures() {
  return {
    // M73 group console
    groupKpiValues: F.GROUP_KPI_VALUES,
    groupCatalogueItems: F.GROUP_CATALOGUE_ITEMS,
    catalogueAdoptions: F.CATALOGUE_ADOPTIONS,
    groupSettings: F.GROUP_SETTINGS,
    settingOverrides: F.SETTING_OVERRIDES,
    franchiseAgreements: F.FRANCHISE_AGREEMENTS,
    royaltyStatements: F.ROYALTY_STATEMENTS,
    comparisonSuggestions: F.COMPARISON_SUGGESTIONS,
    // M74 reports
    reportDefinitions: F.BI_REPORT_DEFINITIONS,
    reportRuns: F.BI_REPORT_RUNS,
    reportSchedules: F.BI_REPORT_SCHEDULES,
    dashboards: F.BI_DASHBOARDS,
    nlReportDrafts: F.BI_NL_REPORT_DRAFTS,
    // M75 integrations
    apiClients: F.HUB_API_CLIENTS,
    webhookSubscriptions: F.HUB_WEBHOOKS,
    webhookDeliveries: F.HUB_DELIVERIES,
    integrationConnections: F.HUB_CONNECTIONS,
    syncJobs: F.HUB_SYNC_JOBS,
    mappingSets: F.HUB_MAPPING_SETS,
    mappingSuggestions: F.HUB_MAPPING_SUGGESTIONS,
    // M76 marketplace
    marketplaceExtensions: F.MKT_EXTENSIONS,
    extensionVersions: F.MKT_VERSIONS,
    extensionReviews: F.MKT_REVIEWS,
    extensionInstalls: F.MKT_INSTALLS,
    // M78 websites
    websites: F.WEB_SITES,
    websitePages: F.WEB_PAGES,
    websitePageDrafts: F.WEB_PAGE_DRAFTS,
    // M77 mobile apps
    mobileAppProfiles: F.APP_PROFILES,
    mobileAppSigningKeys: F.APP_KEYS,
    mobileAppBuilds: F.APP_BUILDS,
    mobileAppListings: F.APP_LISTINGS,
    mobileAppReleases: F.APP_RELEASES,
    // M79 campus servers
    edgeNodes: F.EDGE_NODES,
    edgeHealth: F.EDGE_HEALTH,
    edgeEnrolments: F.EDGE_ENROLMENTS,
    edgeConflicts: F.EDGE_CONFLICTS,
    // M80 devices
    iotDevices: F.IOT_DEVICES,
    iotIdentities: F.IOT_IDENTITIES,
    iotReadings: F.IOT_READINGS,
    iotAccessEvents: F.IOT_EVENTS,
    iotMeters: F.IOT_METERS,
    iotSuggestions: F.IOT_SUGGESTIONS,
    // M81 sustainability
    esgRecords: F.ESG_FX_RECORDS,
    esgFactors: F.ESG_FX_FACTORS,
    esgReports: F.ESG_FX_REPORTS,
    esgReportDrafts: F.ESG_FX_DRAFTS,
    // M92 cameras (Stage 10)
    cameraRecorders: F.CAMERA_RECORDERS,
    cameras: F.CAMERAS,
    cameraProblems: F.CAMERA_PROBLEMS,
    cameraClassroomRules: F.CAMERA_CLASSROOM_RULES,
    cameraViewers: F.CAMERA_VIEWERS,
    cameraViewings: F.CAMERA_VIEWINGS,
  };
}
