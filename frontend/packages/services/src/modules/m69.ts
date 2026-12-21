import {
  CreditTransferSchema,
  ExchangeAgreementSchema,
  ExchangeEnrolmentSchema,
  InternationalProfileSchema,
  MobilityChecklistSchema,
  PAGE_SIZE_MAX,
  VisaRecordSchema,
  pageSchema,
  type CreditTransferStatus,
  type ExchangeAgreementStatus,
  type ExchangeDirection,
  type ExchangeEnrolmentStatus,
  type InternationalSponsor,
  type MobilityChecklistDecision,
  type VisaStatus,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const InternationalProfilePage = pageSchema(InternationalProfileSchema);
const VisaRecordPage = pageSchema(VisaRecordSchema);
const ExchangeAgreementPage = pageSchema(ExchangeAgreementSchema);
const ExchangeEnrolmentPage = pageSchema(ExchangeEnrolmentSchema);
const CreditTransferPage = pageSchema(CreditTransferSchema);
const MobilityChecklistPage = pageSchema(MobilityChecklistSchema);

export interface InternationalProfileFilters {
  readonly sponsor?: InternationalSponsor;
}

export interface VisaRecordFilters {
  readonly learnerId?: string;
  readonly status?: VisaStatus;
}

export interface ExchangeAgreementFilters {
  readonly status?: ExchangeAgreementStatus;
  readonly direction?: ExchangeDirection;
}

export interface ExchangeEnrolmentFilters {
  readonly agreementId?: string;
  readonly status?: ExchangeEnrolmentStatus;
}

export interface CreditTransferFilters {
  readonly status?: CreditTransferStatus;
}

export interface MobilityChecklistFilters {
  readonly decision?: MobilityChecklistDecision;
}

export function useInternationalProfiles(filters: InternationalProfileFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m69.internationalProfiles(s, filters),
    (c, signal) =>
      c.get(
        "/international-profiles",
        InternationalProfilePage,
        { ...all, ...filters },
        { signal },
      ),
  );
}

export function useVisaRecords(filters: VisaRecordFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m69.visaRecords(s, filters),
    (c, signal) => c.get("/visa-records", VisaRecordPage, { ...all, ...filters }, { signal }),
  );
}

export function useExchangeAgreements(filters: ExchangeAgreementFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m69.exchangeAgreements(s, filters),
    (c, signal) =>
      c.get("/exchange-agreements", ExchangeAgreementPage, { ...all, ...filters }, { signal }),
  );
}

export function useExchangeEnrolments(filters: ExchangeEnrolmentFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m69.exchangeEnrolments(s, filters),
    (c, signal) =>
      c.get("/exchange-enrolments", ExchangeEnrolmentPage, { ...all, ...filters }, { signal }),
  );
}

export function useCreditTransfers(filters: CreditTransferFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m69.creditTransfers(s, filters),
    (c, signal) =>
      c.get("/credit-transfers", CreditTransferPage, { ...all, ...filters }, { signal }),
  );
}

export function useMobilityChecklists(filters: MobilityChecklistFilters = {}, enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m69.mobilityChecklists(s, filters),
    (c, signal) =>
      c.get("/mobility-checklists", MobilityChecklistPage, { ...all, ...filters }, { signal }),
    enabled,
    NO_PERSIST,
  );
}

export function useInternationalProfile(id: string) {
  return useScopedQuery(
    (s) => queryKeys.m69.internationalProfile(s, id),
    (c, signal) =>
      c.get(
        `/international-profiles/${encodeURIComponent(id)}`,
        InternationalProfileSchema,
        {},
        { signal },
      ),
  );
}
export * from "./m69-files";
