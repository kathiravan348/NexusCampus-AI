import {
  RecruiterSchema,
  PlacementDriveSchema,
  PlacementApplicationSchema,
  PlacementOfferSchema,
  GuidanceSessionSchema,
  JobMatchSchema,
  ResumeReviewSchema,
  type RecruiterInput,
  type RecruiterPatch,
  type PlacementDriveInput,
  type PlacementDrivePatch,
  type RoundResultInput,
  type PlacementOfferInput,
  type GuidanceSessionInput,
  type GuidanceSessionPatch,
  type JobMatchDecisionInput,
  type PlacementApplicationInput,
  type PlacementOfferResponseInput,
  type ResumeReviewRequestInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefix: keyof typeof queryKeys.m67,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: queryKeys.m67[prefix](scope, null).slice(0, -1) });
      return result;
    },
  });
}

export function useCreateRecruiter() {
  return useOnlineWrite(
    "POST",
    (input: RecruiterInput) => ({ path: "/recruiters", body: input }),
    RecruiterSchema,
    "recruiters",
  );
}

export function useUpdateRecruiter() {
  return useOnlineWrite(
    "PATCH",
    ({ recruiterId, input }: { recruiterId: string; input: RecruiterPatch }) => ({
      path: `/recruiters/${encodeURIComponent(recruiterId)}`,
      body: input,
    }),
    RecruiterSchema,
    "recruiters",
  );
}

export function useCreateDrive() {
  return useOnlineWrite(
    "POST",
    (input: PlacementDriveInput) => ({ path: "/placement-drives", body: input }),
    PlacementDriveSchema,
    "placementDrives",
  );
}

export function useUpdateDrive() {
  return useOnlineWrite(
    "PATCH",
    ({ driveId, input }: { driveId: string; input: PlacementDrivePatch }) => ({
      path: `/placement-drives/${encodeURIComponent(driveId)}`,
      body: input,
    }),
    PlacementDriveSchema,
    "placementDrives",
  );
}

export function useRecordRoundResult() {
  return useOnlineWrite(
    "POST",
    ({ applicationId, input }: { applicationId: string; input: RoundResultInput }) => ({
      path: `/placement-applications/${encodeURIComponent(applicationId)}/result`,
      body: input,
    }),
    PlacementApplicationSchema,
    "placementApplications",
  );
}

export function useMakeOffer() {
  return useOnlineWrite(
    "POST",
    (input: PlacementOfferInput) => ({ path: "/placement-offers", body: input }),
    PlacementOfferSchema,
    "placementOffers",
  );
}

export function useRevokeOffer() {
  return useOnlineWrite(
    "POST",
    ({ offerId }: { offerId: string }) => ({
      path: `/placement-offers/${encodeURIComponent(offerId)}/revoke`,
    }),
    PlacementOfferSchema,
    "placementOffers",
  );
}

export function useAddGuidanceSession() {
  return useOnlineWrite(
    "POST",
    (input: GuidanceSessionInput) => ({ path: "/guidance-sessions", body: input }),
    GuidanceSessionSchema,
    "guidanceSessions",
  );
}

export function useUpdateGuidanceSession() {
  return useOnlineWrite(
    "PATCH",
    ({ sessionId, input }: { sessionId: string; input: GuidanceSessionPatch }) => ({
      path: `/guidance-sessions/${encodeURIComponent(sessionId)}`,
      body: input,
    }),
    GuidanceSessionSchema,
    "guidanceSessions",
  );
}

export function useDecideJobMatch() {
  return useOnlineWrite(
    "POST",
    ({ matchId, input }: { matchId: string; input: JobMatchDecisionInput }) => ({
      path: `/job-matches/${encodeURIComponent(matchId)}/decide`,
      body: input,
    }),
    JobMatchSchema,
    "jobMatches",
  );
}

export function useApplyToDrive() {
  return useOnlineWrite(
    "POST",
    (input: PlacementApplicationInput) => ({ path: "/placement-applications", body: input }),
    PlacementApplicationSchema,
    "placementApplications",
  );
}

export function useWithdrawApplication() {
  return useOnlineWrite(
    "POST",
    ({ applicationId }: { applicationId: string }) => ({
      path: `/placement-applications/${encodeURIComponent(applicationId)}/withdraw`,
    }),
    PlacementApplicationSchema,
    "placementApplications",
  );
}

export function useRespondToOffer() {
  return useOnlineWrite(
    "POST",
    ({ offerId, input }: { offerId: string; input: PlacementOfferResponseInput }) => ({
      path: `/placement-offers/${encodeURIComponent(offerId)}/respond`,
      body: input,
    }),
    PlacementOfferSchema,
    "placementOffers",
  );
}

export function useRequestResumeReview() {
  return useOnlineWrite(
    "POST",
    (input: ResumeReviewRequestInput) => ({ path: "/resume-reviews", body: input }),
    ResumeReviewSchema,
    "resumeReviews",
  );
}
