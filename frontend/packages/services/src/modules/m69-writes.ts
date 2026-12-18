import {
  InternationalProfileSchema,
  VisaRecordSchema,
  ExchangeAgreementSchema,
  ExchangeEnrolmentSchema,
  CreditTransferSchema,
  MobilityChecklistSchema,
  type InternationalProfileInput,
  type InternationalProfilePatch,
  type VisaRecordInput,
  type VisaRecordPatch,
  type ExchangeAgreementInput,
  type ExchangeAgreementPatch,
  type ExchangeEnrolmentInput,
  type ExchangeEnrolmentStatusInput,
  type CreditTransferDecisionInput,
  type MobilityChecklistDecisionInput,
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
        queryKey: queryKeys.m69.internationalProfiles(scope, null).slice(0, -2),
      });
      return result;
    },
  });
}

export function useAddInternationalProfile() {
  return useOnlineWrite(
    "POST",
    (body: InternationalProfileInput) => ({ path: "/international-profiles", body }),
    InternationalProfileSchema,
  );
}

export function useUpdateInternationalProfile() {
  return useOnlineWrite(
    "PATCH",
    ({ profileId, input }: { profileId: string; input: InternationalProfilePatch }) => ({
      path: `/international-profiles/${encodeURIComponent(profileId)}`,
      body: input,
    }),
    InternationalProfileSchema,
  );
}

export function useAddVisaRecord() {
  return useOnlineWrite(
    "POST",
    (body: VisaRecordInput) => ({ path: "/visa-records", body }),
    VisaRecordSchema,
  );
}

export function useUpdateVisaRecord() {
  return useOnlineWrite(
    "PATCH",
    ({ visaId, input }: { visaId: string; input: VisaRecordPatch }) => ({
      path: `/visa-records/${encodeURIComponent(visaId)}`,
      body: input,
    }),
    VisaRecordSchema,
  );
}

export function useAddExchangeAgreement() {
  return useOnlineWrite(
    "POST",
    (body: ExchangeAgreementInput) => ({ path: "/exchange-agreements", body }),
    ExchangeAgreementSchema,
  );
}

export function useUpdateExchangeAgreement() {
  return useOnlineWrite(
    "PATCH",
    ({ agreementId, input }: { agreementId: string; input: ExchangeAgreementPatch }) => ({
      path: `/exchange-agreements/${encodeURIComponent(agreementId)}`,
      body: input,
    }),
    ExchangeAgreementSchema,
  );
}

export function useAddExchangeEnrolment() {
  return useOnlineWrite(
    "POST",
    (body: ExchangeEnrolmentInput) => ({ path: "/exchange-enrolments", body }),
    ExchangeEnrolmentSchema,
  );
}

export function useSetExchangeEnrolmentStatus() {
  return useOnlineWrite(
    "POST",
    ({ enrolmentId, input }: { enrolmentId: string; input: ExchangeEnrolmentStatusInput }) => ({
      path: `/exchange-enrolments/${encodeURIComponent(enrolmentId)}/status`,
      body: input,
    }),
    ExchangeEnrolmentSchema,
  );
}

export function useDecideCreditTransfer() {
  return useOnlineWrite(
    "POST",
    ({ transferId, input }: { transferId: string; input: CreditTransferDecisionInput }) => ({
      path: `/credit-transfers/${encodeURIComponent(transferId)}/decide`,
      body: input,
    }),
    CreditTransferSchema,
  );
}

export function useDecideMobilityChecklist() {
  return useOnlineWrite(
    "POST",
    ({ checklistId, input }: { checklistId: string; input: MobilityChecklistDecisionInput }) => ({
      path: `/mobility-checklists/${encodeURIComponent(checklistId)}/decide`,
      body: input,
    }),
    MobilityChecklistSchema,
  );
}
