import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { icuCasesJson, messageKeysJson, reportLabelsJson, siteTextsJson } from "./catalogue";
import { designTokensJson } from "./design-tokens";
import { paritySamplesJson } from "./parity";
import { demoFixtures, demoFixturesJson, systemRoles, systemRolesJson } from "./export";
import { STAGE6_ENTITLEMENTS, STAGE6_PERMISSIONS, STAGE6_ROLE_PERMISSIONS } from "./stage6-access";
import {
  STAGE10_ENTITLEMENTS,
  STAGE10_PERMISSIONS,
  STAGE10_ROLE_PERMISSIONS,
} from "./stage10-access";
import { STAGE7_ENTITLEMENTS, STAGE7_PERMISSIONS, STAGE7_ROLE_PERMISSIONS } from "./stage7-access";
import { roleId, SYSTEM_ROLE_KEYS } from "./ids";

const EXPORTED = path.resolve(
  __dirname,
  "../../../../../backend/src/nexus/seed/demo_fixtures.json",
);

describe("demo fixtures export (backend seed, NEX-043)", () => {
  it("gives every tenant a region the backend cells know (D45: in / eu) or a later region", () => {
    for (const t of demoFixtures().tenants) expect(t.region, t.id).toMatch(/^(in|eu|us|me|apac)$/);
  });

  it("exports the stored Stage 5 collections with global payroll packs", () => {
    const { stage5, tenants } = demoFixtures();
    const {
      payrollRulePacks,
      purchaseThreeWayMatches,
      statutoryReturnPacks,
      accreditationFrameworks,
      accreditationCriteria,
      ...tenantCollections
    } = stage5;
    expect(Object.keys(tenantCollections)).toEqual([
      "positions",
      "staffEmployments",
      "onboardingTasks",
      "jobPosts",
      "applicants",
      "cvScreeningSuggestions",
      "interviews",
      "offers",
      "shifts",
      "shiftAssignments",
      "staffClockEvents",
      "staffAttendanceDays",
      "leaveTypes",
      "leavePolicies",
      "leaveBalances",
      "staffLeaveRequests",
      "salaryStructures",
      "payRuns",
      "payslips",
      "statutoryFilings",
      "bankPaymentFiles",
      "payrollAnomalyFlags",
      "appraisalCycles",
      "staffGoals",
      "staffObservations",
      "appraisalReviews",
      "pdCourses",
      "staffCertifications",
      "appraisalAiSuggestions",
      "coverRequests",
      "coverProposals",
      "coverAssignments",
      "coverFairnessRules",
      "inventoryStores",
      "stockItems",
      "stockLevels",
      "stockMovements",
      "assets",
      "stockCounts",
      "stockCountLines",
      "assetAudits",
      "assetAuditLines",
      "stockReorderSuggestions",
      "vendors",
      "purchaseRequisitions",
      "vendorQuotes",
      "procurementQuoteComparisons",
      "purchaseOrders",
      "goodsReceipts",
      "vendorInvoices",
      "facilityBookings",
      "maintenanceTickets",
      "maintenancePlans",
      "maintenanceAiTriages",
      "serviceCatalogueItems",
      "serviceRequests",
      "serviceRequestEvents",
      "serviceDeskAiSuggestions",
      "labSafetyLogEntries",
      "labRiskChecks",
      "equipmentCalibrations",
      "practicalCompetencies",
      "practicalLogEntries",
      "aidSponsors",
      "aidProgrammes",
      "aidApplications",
      "aidMeansTests",
      "aidEligibilityMatches",
      "aidAwards",
      "aidRenewalChecks",
      "aidDisbursements",
      "aidSponsorReports",
      "statutoryReturnRuns",
      "statutoryReturnIssues",
      "archiveRecords",
      "archiveRecordVersions",
      "governanceBodies",
      "governanceMeetings",
      "governanceResolutions",
      "governanceMinutes",
      "governanceMinutesAiSummaries",
      "policies",
      "policyVersions",
      "policyAcknowledgements",
      "researchProjects",
      "researchGrants",
      "researchBudgetLines",
      "researchPublications",
      "researchEthicsApprovals",
      "accreditationEvidenceLinks",
      "accreditationSelfStudyReports",
    ]);
    const tenantIds = new Set(tenants.map(({ id }) => id));
    for (const rows of Object.values(tenantCollections)) {
      expect(rows.length).toBeGreaterThan(0);
      for (const { tenantId } of rows) expect(tenantIds.has(tenantId)).toBe(true);
    }
    // Three-way matches carry no tenantId in their contract; the seed takes their invoice's tenant.
    const invoiceIds = new Set(stage5.vendorInvoices.map(({ id }) => id));
    expect(purchaseThreeWayMatches.length).toBeGreaterThan(0);
    for (const { vendorInvoiceId } of purchaseThreeWayMatches)
      expect(invoiceIds.has(vendorInvoiceId)).toBe(true);
    // Global rows (D185): return packs have no tenant; a framework is global (null) or a demo tenant's, and its
    // criteria follow it.
    for (const pack of statutoryReturnPacks) expect(pack).not.toHaveProperty("tenantId");
    const frameworkIds = new Set(accreditationFrameworks.map(({ id }) => id));
    expect(accreditationFrameworks.some(({ tenantId }) => tenantId === null)).toBe(true);
    for (const { tenantId } of accreditationFrameworks) {
      if (tenantId !== null) expect(tenantIds.has(tenantId)).toBe(true);
    }
    for (const { frameworkId } of accreditationCriteria)
      expect(frameworkIds.has(frameworkId)).toBe(true);
    expect(payrollRulePacks.length).toBeGreaterThan(0);
    for (const pack of payrollRulePacks) expect(pack).not.toHaveProperty("tenantId");
  });

  it("exports every Stage 4 seed collection with tenant-scoped rows", () => {
    const fixtures = demoFixtures();
    const keys: (keyof typeof fixtures.stage4)[] = [
      "outcomeFrameworks",
      "outcomes",
      "outcomeMappings",
      "syllabusUnits",
      "lessonPlans",
      "coverageEntries",
      "courseSpaces",
      "courseModules",
      "courseItems",
      "courseProgress",
      "discussionThreads",
      "discussionPosts",
      "contentAssets",
      "contentItems",
      "contentAttempts",
      "assignments",
      "assignmentSubmissions",
      "submissionFeedback",
      "aiMarkingSuggestions",
      "peerReviews",
      "originalitySignals",
      "questionBanks",
      "questionItems",
      "onlineTests",
      "testAttempts",
      "testResponses",
      "itemStatistics",
      "proctoringSettings",
      "proctoringSessions",
      "recordingSegments",
      "proctoringFlags",
      "masteryRecords",
      "learningPaths",
      "tutorSettings",
      "tutorSessions",
      "tutorMessages",
      "liveSessions",
      "liveJoins",
      "liveRecordings",
      "liveSummaries",
      "diaryEntries",
      "observations",
      "milestoneProgress",
      "pickupChecks",
      "ratioSnapshots",
      "daySummaries",
      "supportPlans",
      "supportGoals",
      "supportAccommodations",
      "supportSessions",
      "supportGoalProgress",
      "engagementSnapshots",
      "riskScores",
      "interventions",
      "mediaSharingConsents",
      "learnerMediaConsents",
      "mediaItems",
      "portfolios",
      "portfolioEntries",
      "catalogueRecords",
      "libraryCopies",
      "loans",
      "holds",
      "libraryFines",
      "readingRecommendations",
      "testSeries",
      "testRanks",
      "doubts",
      "doubtAnswers",
      "weakTopicPlans",
      "catalogueCourses",
      "sessionPacks",
      "packPurchases",
      "classSessions",
      "sessionBookings",
      "levelExams",
      "practiceFeedback",
      "programRequirements",
      "registrationWindows",
      "electiveRegistrations",
      "degreeAudits",
      "theses",
      "pathAdvice",
      "storeProducts",
      "coupons",
      "affiliates",
      "storeOrders",
      "storeSubscriptions",
      "affiliateConversions",
      "surveys",
      "surveyResponses",
      "credentialTemplates",
      "issuedCredentials",
      "credentialHidden",
      "credentialVerifications",
    ];
    expect(Object.keys(fixtures.stage4)).toEqual(expect.arrayContaining(keys));
    const tenantIds = new Set(fixtures.tenants.map((tenant) => tenant.id));
    for (const key of keys) {
      const rows = fixtures.stage4[key];
      expect(rows.length, key).toBeGreaterThan(0);
      for (const row of rows) expect(tenantIds.has(row.tenantId), key).toBe(true);
    }
  });

  it("exports credential verification rows only for issued demo credentials", () => {
    const { issuedCredentials, credentialVerifications } = demoFixtures().stage4;
    for (const row of credentialVerifications) {
      expect(row.result).not.toBe("not_found");
      expect(issuedCredentials).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            verificationCode: row.verificationCode,
            tenantId: row.tenantId,
          }),
        ]),
      );
    }
  });

  it("exports the source consents referenced by tutor sessions and learner media consent", () => {
    const { consents, stage4 } = demoFixtures();
    const sourceConsents = [...consents, ...stage4.mediaSharingConsents];
    for (const row of [...stage4.learnerMediaConsents, ...stage4.tutorSessions]) {
      if (row.consentId === null) continue;
      expect(sourceConsents.filter((consent) => consent.id === row.consentId)).toMatchObject([
        { tenantId: row.tenantId },
      ]);
    }
  });

  it("exports the stored Stage 6 (part 1) collections with tenant-scoped rows", () => {
    const { stage6, tenants } = demoFixtures();
    const { vehiclePositions, ...tenantCollections } = stage6;
    expect(Object.keys(tenantCollections)).toEqual([
      "visitorPasses",
      "gateLogEntries",
      "gateRestrictions",
      "emergencyEvents",
      "emergencyBroadcasts",
      "musterEntries",
      "reunifications",
      "crisisLogEntries",
      "emergencyAiDrafts",
      "clinicVisits",
      "allergies",
      "immunisations",
      "medicationOrders",
      "medicationAdministrations",
      "healthIncidents",
      "behaviourPoints",
      "behaviourIncidents",
      "counsellingSessions",
      "safeguardingCases",
      "safeguardingChronology",
      "riskSignals",
      "campusCards",
      "wallets",
      "walletEntries",
      "topUps",
      "spendingLimits",
      "accessTaps",
      "menuItems",
      "dailyMenus",
      "mealPlans",
      "preOrders",
      "posSales",
      "demandForecasts",
      "shopProducts",
      "shopVariants",
      "shopOrders",
      "shopSales",
      "restockSuggestions",
      "transportRoutes",
      "vehicles",
      "driverAssignments",
      "stopAssignments",
      "transportTrips",
      "boardingScans",
      "delayAlerts",
      "routeSuggestions",
    ]);
    const tenantIds = new Set(tenants.map(({ id }) => id));
    for (const [key, rows] of Object.entries(tenantCollections)) {
      expect(rows.length, key).toBeGreaterThan(0);
      for (const { tenantId } of rows) expect(tenantIds.has(tenantId), key).toBe(true);
    }
    const tripIds = new Set(stage6.transportTrips.map(({ id }) => id));
    expect(vehiclePositions.length).toBeGreaterThan(0);
    for (const { tripId } of vehiclePositions) expect(tripIds.has(tripId)).toBe(true);
  });

  it("exports every Stage 6 (part 2) stored collection", () => {
    const { stage6b, tenants } = demoFixtures();
    expect(Object.keys(stage6b)).toEqual([
      "hostelBlocks",
      "hostelRooms",
      "bedAllocations",
      "rollCalls",
      "rollCallMarks",
      "outPasses",
      "messSubscriptions",
      "allocationSuggestions",
      "campusEvents",
      "clubs",
      "clubMemberships",
      "eventRegistrations",
      "houses",
      "housePoints",
      "eventPlanDrafts",
      "sportTeams",
      "sportFixtures",
      "matchContributions",
      "trainingSessions",
      "trainingAttendance",
      "fitnessRecords",
      "trips",
      "tripVersions",
      "riskAssessments",
      "tripAiDrafts",
      "tripConsents",
      "tripPayments",
      "tripRollCalls",
      "recruiters",
      "placementDrives",
      "placementApplications",
      "placementOffers",
      "guidanceSessions",
      "resumeReviews",
      "jobMatches",
      "internships",
      "logbookEntries",
      "employerReviews",
      "logbookSummaries",
      "internationalProfiles",
      "visaRecords",
      "exchangeAgreements",
      "exchangeEnrolments",
      "creditTransfers",
      "mobilityChecklists",
      "alumni",
      "alumniEvents",
      "endowmentFunds",
      "campaigns",
      "donations",
      "donorSegments",
      "appealDrafts",
    ]);
    const tenantIds = new Set(tenants.map(({ id }) => id));
    for (const [key, rows] of Object.entries(stage6b)) {
      expect(rows.length, key).toBeGreaterThan(0);
      for (const { tenantId } of rows) expect(tenantIds.has(tenantId), key).toBe(true);
    }
  });

  it("exports Stage 7 rows that belong to a demo tenant or to the platform", () => {
    const { stage7, tenants } = demoFixtures();
    const tenantIds = new Set<string>(tenants.map(({ id }) => id));
    const collections: Record<string, readonly object[]> = stage7;
    for (const [key, rows] of Object.entries(collections)) {
      if (key !== "comparisonSuggestions") expect(rows.length, key).toBeGreaterThan(0);
      for (const row of rows) {
        if (!("tenantId" in row) || row.tenantId === null) continue;
        expect(tenantIds.has(String(row.tenantId)), key).toBe(true);
      }
    }
    const platform = stage7.esgFactors.filter(({ tenantId }) => tenantId === null);
    for (const { sourceLabel } of platform) expect(sourceLabel).toContain("not for reporting");
  });

  it.each([
    [6, STAGE6_PERMISSIONS, STAGE6_ROLE_PERMISSIONS, STAGE6_ENTITLEMENTS],
    [7, STAGE7_PERMISSIONS, STAGE7_ROLE_PERMISSIONS, STAGE7_ENTITLEMENTS],
    [10, STAGE10_PERMISSIONS, STAGE10_ROLE_PERMISSIONS, STAGE10_ENTITLEMENTS],
  ] as const)(
    "exports Stage %i permissions, system-role grants and entitlements once",
    (_, stagePermissions, stageGrants, stageEntitlements) => {
      const { permissions, roles, entitlements, tenants } = demoFixtures();
      const stageCodes = stagePermissions.map(({ code }) => code);
      const exportedCodes = permissions.map(({ code }) => code);

      expect(new Set(exportedCodes).size).toBe(exportedCodes.length);
      for (const perm of stagePermissions) {
        expect(permissions.filter(({ code }) => code === perm.code)).toEqual([perm]);
      }

      for (const { id: tenantId } of tenants) {
        for (const key of SYSTEM_ROLE_KEYS) {
          const role = roles.find(({ id }) => id === roleId(tenantId, key));
          expect(role, `${tenantId}:${key}`).toBeDefined();
          const roleCodes = role!.permissions.filter((code) => stageCodes.includes(code));
          expect(roleCodes, `${tenantId}:${key}`).toEqual([...stageGrants[key]]);
        }
      }

      for (const ent of stageEntitlements) {
        expect(
          entitlements.filter(
            ({ tenantId, moduleId }) => tenantId === ent.tenantId && moduleId === ent.moduleId,
          ),
        ).toEqual([ent]);
      }
    },
  );

  it("matches the committed backend seed file (run `pnpm --filter @nexus/mocks export:fixtures`)", () => {
    expect(readFileSync(EXPORTED, "utf8").replace(/\r\n/g, "\n")).toBe(demoFixturesJson());
  });

  it("exports one list of rights per built-in role, the same in every institution (NEX-784)", () => {
    const { roles, tenants } = demoFixtures();
    const list = systemRoles();
    expect(list.map((role) => role.key)).toEqual([
      "owner",
      "admin",
      "teacher",
      "guardian",
      "learner",
    ]);
    for (const role of roles) {
      const same = list.find((row) => role.id.endsWith(`-${row.key}`));
      expect(same?.permissions).toEqual([...role.permissions].sort());
      expect(same?.allowedScopeKinds).toEqual(role.allowedScopeKinds);
    }
    expect(roles).toHaveLength(tenants.length * list.length);
    const approvers = list.filter((role) => role.permissions.includes("m83.grant.approve"));
    expect(approvers.map((role) => role.key)).toEqual(["owner"]);
    const file = path.resolve(EXPORTED, "../../provisioning/system_roles.json");
    expect(readFileSync(file, "utf8").replace(/\r\n/g, "\n")).toBe(systemRolesJson());
  });

  it("matches the committed backend design tokens (contrast guard parity, NEX-053)", () => {
    const tokens = path.resolve(EXPORTED, "../../modules/m03/design_tokens.json");
    expect(readFileSync(tokens, "utf8").replace(/\r\n/g, "\n")).toBe(designTokensJson());
  });

  it("matches the committed backend message keys and ICU cases (texts API, NEX-054)", () => {
    const keys = path.resolve(EXPORTED, "../../modules/m04/message_keys.json");
    const cases = path.resolve(EXPORTED, "../../../../tests/m04/icu_cases.json");
    expect(readFileSync(keys, "utf8").replace(/\r\n/g, "\n")).toBe(messageKeysJson());
    expect(readFileSync(cases, "utf8").replace(/\r\n/g, "\n")).toBe(icuCasesJson());
  });

  it("matches the committed column headings of report files (NEX-688)", () => {
    const labels = path.resolve(EXPORTED, "../../modules/m74/labels.json");
    expect(readFileSync(labels, "utf8").replace(/\r\n/g, "\n")).toBe(reportLabelsJson());
  });

  it("matches the committed texts of the public websites (NEX-697)", () => {
    const texts = path.resolve(EXPORTED, "../../modules/m78/site_texts.json");
    expect(readFileSync(texts, "utf8").replace(/\r\n/g, "\n")).toBe(siteTextsJson());
  });

  it("matches the committed contract parity samples (Pydantic models, NEX-059)", () => {
    const samples = path.resolve(EXPORTED, "../../../../tests/parity/samples.json");
    expect(readFileSync(samples, "utf8").replace(/\r\n/g, "\n")).toBe(paritySamplesJson());
  });
});
