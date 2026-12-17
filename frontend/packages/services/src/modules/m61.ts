import {
  AllergySchema,
  ClinicVisitSchema,
  HealthIncidentSchema,
  ImmunisationSchema,
  MedicationAdministrationSchema,
  MedicationOrderSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AllergySeverity,
  type InjuryLevel,
  type PatientKind,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

/**
 * M61 health centre reads (NEX-517). Restricted health data (D192 rule 2): every read is audited by the server.
 * Write hooks come with the screens (NEX-520).
 */

const all = { pageSize: PAGE_SIZE_MAX };
const VisitPage = pageSchema(ClinicVisitSchema);
const AllergyPage = pageSchema(AllergySchema);
const ImmunisationPage = pageSchema(ImmunisationSchema);
const IncidentPage = pageSchema(HealthIncidentSchema);
const OrderPage = pageSchema(MedicationOrderSchema);
const DosePage = pageSchema(MedicationAdministrationSchema);

export interface ClinicVisitFilters {
  readonly campusId?: string;
  readonly patientKind?: PatientKind;
  /** Only visits that have not closed. */
  readonly open?: boolean;
  /** UTC instants over `arrivedAt`. */
  readonly from?: string;
  readonly to?: string;
}

export interface AllergyFilters {
  readonly learnerId?: string;
  readonly severity?: AllergySeverity;
}

export interface HealthIncidentFilters {
  readonly learnerId?: string;
  readonly emergencyEventId?: string;
  readonly injury?: InjuryLevel;
}

export interface MedicationOrderFilters {
  readonly learnerId?: string;
  /** Only orders with no end date or one not yet passed. */
  readonly active?: boolean;
}

export function useClinicVisits(filters: ClinicVisitFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.clinicVisits(s, filters),
    (c, signal) => c.get("/clinic-visits", VisitPage, { ...all, ...filters }, { signal }),
  );
}

export function useClinicVisit(visitId: string | null) {
  const path = `/clinic-visits/${encodeURIComponent(visitId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m61.clinicVisit(s, visitId),
    (c, signal) => c.get(path, ClinicVisitSchema, undefined, { signal }),
    visitId !== null,
  );
}

export function useAllergies(filters: AllergyFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.allergies(s, filters),
    (c, signal) => c.get("/allergies", AllergyPage, { ...all, ...filters }, { signal }),
  );
}

export function useImmunisations(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m61.immunisations(s, learnerId),
    (c, signal) => c.get("/immunisations", ImmunisationPage, query, { signal }),
  );
}

export function useHealthIncidents(filters: HealthIncidentFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.incidents(s, filters),
    (c, signal) => c.get("/health-incidents", IncidentPage, { ...all, ...filters }, { signal }),
  );
}

export function useHealthIncident(incidentId: string | null) {
  const path = `/health-incidents/${encodeURIComponent(incidentId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m61.incident(s, incidentId),
    (c, signal) => c.get(path, HealthIncidentSchema, undefined, { signal }),
    incidentId !== null,
  );
}

export function useMedicationOrders(filters: MedicationOrderFilters = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.medicationOrders(s, filters),
    (c, signal) => c.get("/medication-orders", OrderPage, { ...all, ...filters }, { signal }),
  );
}

export function useMedicationAdministrations(orderId: string | null = null) {
  const query = orderId === null ? all : { ...all, orderId };
  return useScopedQuery(
    (s) => queryKeys.m61.medicationAdministrations(s, orderId),
    (c, signal) => c.get("/medication-administrations", DosePage, query, { signal }),
  );
}
