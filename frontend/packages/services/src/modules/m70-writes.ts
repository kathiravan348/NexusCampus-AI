import {
  AlumnusSchema,
  AlumniEventSchema,
  EndowmentFundSchema,
  CampaignSchema,
  DonationSchema,
  DonorSegmentSchema,
  AppealDraftSchema,
  type AlumnusInput,
  type AlumnusPatch,
  type AlumnusConsentInput,
  type AlumnusStatusInput,
  type AlumniEventInput,
  type AlumniEventPatch,
  type AlumniEventStatusInput,
  type EndowmentFundInput,
  type EndowmentFundPatch,
  type CampaignInput,
  type CampaignPatch,
  type CampaignStatusInput,
  type OfflineDonationInput,
  type DonorSegmentDecisionInput,
  type AppealDraftDecisionInput,
  type AppealSendInput,
  type RefundEntryInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useServices } from "../query";

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body: unknown },
  schema: Parser<R>,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && !navigator.onLine) throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({
        queryKey: queryKeys.m70.alumni(scope, null).slice(0, -2),
      });
      return result;
    },
  });
}

export function useAddAlumnus() {
  return useOnlineWrite("POST", (body: AlumnusInput) => ({ path: "/alumni", body }), AlumnusSchema);
}

export function useUpdateAlumnus() {
  return useOnlineWrite(
    "PATCH",
    ({ alumnusId, input }: { alumnusId: string; input: AlumnusPatch }) => ({
      path: `/alumni/${encodeURIComponent(alumnusId)}`,
      body: input,
    }),
    AlumnusSchema,
  );
}

export function useSetAlumnusConsent() {
  return useOnlineWrite(
    "POST",
    ({ alumnusId, input }: { alumnusId: string; input: AlumnusConsentInput }) => ({
      path: `/alumni/${encodeURIComponent(alumnusId)}/consent`,
      body: input,
    }),
    AlumnusSchema,
  );
}

export function useSetAlumnusStatus() {
  return useOnlineWrite(
    "POST",
    ({ alumnusId, input }: { alumnusId: string; input: AlumnusStatusInput }) => ({
      path: `/alumni/${encodeURIComponent(alumnusId)}/status`,
      body: input,
    }),
    AlumnusSchema,
  );
}

export function useAddAlumniEvent() {
  return useOnlineWrite(
    "POST",
    (body: AlumniEventInput) => ({ path: "/alumni-events", body }),
    AlumniEventSchema,
  );
}

export function useUpdateAlumniEvent() {
  return useOnlineWrite(
    "PATCH",
    ({ eventId, input }: { eventId: string; input: AlumniEventPatch }) => ({
      path: `/alumni-events/${encodeURIComponent(eventId)}`,
      body: input,
    }),
    AlumniEventSchema,
  );
}

export function useSetAlumniEventStatus() {
  return useOnlineWrite(
    "POST",
    ({ eventId, input }: { eventId: string; input: AlumniEventStatusInput }) => ({
      path: `/alumni-events/${encodeURIComponent(eventId)}/status`,
      body: input,
    }),
    AlumniEventSchema,
  );
}

export function useAddEndowmentFund() {
  return useOnlineWrite(
    "POST",
    (body: EndowmentFundInput) => ({ path: "/endowment-funds", body }),
    EndowmentFundSchema,
  );
}

export function useUpdateEndowmentFund() {
  return useOnlineWrite(
    "PATCH",
    ({ fundId, input }: { fundId: string; input: EndowmentFundPatch }) => ({
      path: `/endowment-funds/${encodeURIComponent(fundId)}`,
      body: input,
    }),
    EndowmentFundSchema,
  );
}

export function useAddCampaign() {
  return useOnlineWrite(
    "POST",
    (body: CampaignInput) => ({ path: "/campaigns", body }),
    CampaignSchema,
  );
}

export function useUpdateCampaign() {
  return useOnlineWrite(
    "PATCH",
    ({ campaignId, input }: { campaignId: string; input: CampaignPatch }) => ({
      path: `/campaigns/${encodeURIComponent(campaignId)}`,
      body: input,
    }),
    CampaignSchema,
  );
}

export function useSetCampaignStatus() {
  return useOnlineWrite(
    "POST",
    ({ campaignId, input }: { campaignId: string; input: CampaignStatusInput }) => ({
      path: `/campaigns/${encodeURIComponent(campaignId)}/status`,
      body: input,
    }),
    CampaignSchema,
  );
}

export function useRecordDonation() {
  return useOnlineWrite(
    "POST",
    (body: OfflineDonationInput) => ({ path: "/donations", body }),
    DonationSchema,
  );
}

export function useRefundDonation() {
  return useOnlineWrite(
    "POST",
    ({ donationId }: { donationId: string }) => ({
      path: `/donations/${encodeURIComponent(donationId)}/refund`,
      body: {},
    }),
    DonationSchema,
  );
}

export function useDecideDonorSegment() {
  return useOnlineWrite(
    "POST",
    ({ segmentId, input }: { segmentId: string; input: DonorSegmentDecisionInput }) => ({
      path: `/donor-segments/${encodeURIComponent(segmentId)}/decide`,
      body: input,
    }),
    DonorSegmentSchema,
  );
}

export function useDecideAppealDraft() {
  return useOnlineWrite(
    "POST",
    ({ draftId, input }: { draftId: string; input: AppealDraftDecisionInput }) => ({
      path: `/appeal-drafts/${encodeURIComponent(draftId)}/decide`,
      body: input,
    }),
    AppealDraftSchema,
  );
}

/** Sends an approved draft once, to alumni who agree to be contacted. */
export function useSendAppeal() {
  return useOnlineWrite(
    "POST",
    ({ draftId, input }: { draftId: string; input: AppealSendInput }) => ({
      path: `/appeal-drafts/${encodeURIComponent(draftId)}/send`,
      body: input,
    }),
    AppealDraftSchema,
  );
}

/** Posts the ledger entry of a refunded gift (also needs `m19.accounts.manage`). */
export function usePostRefundEntry() {
  const { scope } = useServices();
  const qc = useQueryClient();
  const post = useOnlineWrite(
    "POST",
    ({ donationId, input }: { donationId: string; input: RefundEntryInput }) => ({
      path: `/donations/${encodeURIComponent(donationId)}/refund-entry`,
      body: input,
    }),
    DonationSchema,
  );
  return {
    ...post,
    mutateAsync: async (vars: { donationId: string; input: RefundEntryInput }) => {
      const saved = await post.mutateAsync(vars);
      if (scope) await qc.invalidateQueries({ queryKey: queryKeys.m19.journalEntries(scope) });
      return saved;
    },
  };
}
