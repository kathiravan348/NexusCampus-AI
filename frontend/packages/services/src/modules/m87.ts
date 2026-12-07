import {
  AidApplicationSchema,
  AidAwardSchema,
  AidDisbursementSchema,
  AidEligibilityMatchSchema,
  AidMeansTestSchema,
  AidProgrammeSchema,
  AidRenewalCheckSchema,
  AidSponsorReportSchema,
  AidSponsorSchema,
  PAGE_SIZE_MAX,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const AidSponsorPage = pageSchema(AidSponsorSchema);
const AidProgrammePage = pageSchema(AidProgrammeSchema);
const AidApplicationPage = pageSchema(AidApplicationSchema);
const AidMeansTestPage = pageSchema(AidMeansTestSchema);
const AidAwardPage = pageSchema(AidAwardSchema);
const AidRenewalCheckPage = pageSchema(AidRenewalCheckSchema);
const AidDisbursementPage = pageSchema(AidDisbursementSchema);
const AidSponsorReportPage = pageSchema(AidSponsorReportSchema);
const AidEligibilityMatchPage = pageSchema(AidEligibilityMatchSchema);

export function useAidSponsors() {
  return useScopedQuery(
    (s) => queryKeys.m87.aidSponsors(s),
    (c, signal) => c.get("/aid-sponsors", AidSponsorPage, all, { signal }),
  );
}

export function useAidProgrammes() {
  return useScopedQuery(
    (s) => queryKeys.m87.aidProgrammes(s),
    (c, signal) => c.get("/aid-programmes", AidProgrammePage, all, { signal }),
  );
}

export function useAidApplications() {
  return useScopedQuery(
    (s) => queryKeys.m87.aidApplications(s),
    (c, signal) => c.get("/aid-applications", AidApplicationPage, all, { signal }),
  );
}

export function useAidApplication(applicationId: string | null) {
  const path = `/aid-applications/${encodeURIComponent(applicationId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m87.aidApplication(s, applicationId),
    (c, signal) => c.get(path, AidApplicationSchema, undefined, { signal }),
    applicationId !== null,
  );
}

export function useAidMeansTests(applicationId: string | null = null) {
  const query = applicationId === null ? all : { ...all, applicationId };
  return useScopedQuery(
    (s) => queryKeys.m87.aidMeansTests(s, applicationId),
    (c, signal) => c.get("/aid-means-tests", AidMeansTestPage, query, { signal }),
  );
}

export function useAidAwards(programmeId: string | null = null) {
  const query = programmeId === null ? all : { ...all, programmeId };
  return useScopedQuery(
    (s) => queryKeys.m87.aidAwards(s, programmeId),
    (c, signal) => c.get("/aid-awards", AidAwardPage, query, { signal }),
  );
}

export function useAidRenewalChecks(awardId: string | null = null) {
  const query = awardId === null ? all : { ...all, awardId };
  return useScopedQuery(
    (s) => queryKeys.m87.aidRenewalChecks(s, awardId),
    (c, signal) => c.get("/aid-renewal-checks", AidRenewalCheckPage, query, { signal }),
  );
}

export function useAidDisbursements(awardId: string | null = null) {
  const query = awardId === null ? all : { ...all, awardId };
  return useScopedQuery(
    (s) => queryKeys.m87.aidDisbursements(s, awardId),
    (c, signal) => c.get("/aid-disbursements", AidDisbursementPage, query, { signal }),
  );
}

export function useAidSponsorReports(sponsorId: string | null = null) {
  const query = sponsorId === null ? all : { ...all, sponsorId };
  return useScopedQuery(
    (s) => queryKeys.m87.aidSponsorReports(s, sponsorId),
    (c, signal) => c.get("/aid-sponsor-reports", AidSponsorReportPage, query, { signal }),
  );
}

export function useAidEligibilityMatches(applicationId: string | null = null) {
  const query = applicationId === null ? all : { ...all, applicationId };
  return useScopedQuery(
    (s) => queryKeys.m87.aidEligibilityMatches(s, applicationId),
    (c, signal) => c.get("/aid-eligibility-matches", AidEligibilityMatchPage, query, { signal }),
  );
}
