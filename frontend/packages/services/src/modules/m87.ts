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
  type AidApplication,
  type AidApplicationDecisionInput,
  type AidApplicationInput,
  type AidEligibilityMatch,
  type AidMatchDecisionInput,
} from "@nexus/contracts";
import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { ApiRequestError, type Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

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

const enc = encodeURIComponent;
const noBody = () => undefined;

const aidWritePrefixes = (s: KeyScope): readonly QueryKey[] => [
  queryKeys.m87.aidApplications(s).slice(0, -1),
  queryKeys.m87.aidEligibilityMatches(s, null).slice(0, -1),
];

function invalidateM87(qc: QueryClient, scope: KeyScope): Promise<void[]> {
  return Promise.all(aidWritePrefixes(scope).map((queryKey) => qc.invalidateQueries({ queryKey })));
}

function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

/**
 * M87 online-only writes (L1, D140 rule 3): aid statements and decisions never enter the outbox.
 * Fails with "Connect to save" when offline and sends a fresh `Idempotency-Key` per call.
 */
function useM87OnlineWrite<Input, Result>(
  path: (input: Input) => string,
  body: (input: Input) => unknown,
  schema: Parser<Result>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (isOffline()) throw new Error("Connect to save");
      try {
        const result = await client.send("POST", path(input), body(input), schema, {
          headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
        });
        await invalidateM87(qc, scope);
        return result;
      } catch (error) {
        if (error instanceof ApiRequestError && error.offline) {
          throw new Error("Connect to save");
        }
        throw error;
      }
    },
  });
}

export function useApplyForAid() {
  return useM87OnlineWrite<AidApplicationInput, AidApplication>(
    () => "/aid-applications",
    (input) => input,
    AidApplicationSchema,
  );
}

export function useSubmitAidApplication() {
  return useM87OnlineWrite<{ applicationId: string }, AidApplication>(
    ({ applicationId }) => `/aid-applications/${enc(applicationId)}/submit`,
    noBody,
    AidApplicationSchema,
  );
}

export function useWithdrawAidApplication() {
  return useM87OnlineWrite<{ applicationId: string }, AidApplication>(
    ({ applicationId }) => `/aid-applications/${enc(applicationId)}/withdraw`,
    noBody,
    AidApplicationSchema,
  );
}

export function useReviewAidApplication() {
  return useM87OnlineWrite<{ applicationId: string }, AidApplication>(
    ({ applicationId }) => `/aid-applications/${enc(applicationId)}/review`,
    noBody,
    AidApplicationSchema,
  );
}

export function useDecideAidApplication() {
  return useM87OnlineWrite<
    { applicationId: string; input: AidApplicationDecisionInput },
    AidApplication
  >(
    ({ applicationId }) => `/aid-applications/${enc(applicationId)}/decision`,
    ({ input }) => input,
    AidApplicationSchema,
  );
}

export function useDecideAidEligibilityMatch() {
  return useM87OnlineWrite<{ matchId: string; input: AidMatchDecisionInput }, AidEligibilityMatch>(
    ({ matchId }) => `/aid-eligibility-matches/${enc(matchId)}/decision`,
    ({ input }) => input,
    AidEligibilityMatchSchema,
  );
}
