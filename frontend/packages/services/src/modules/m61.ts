import {
  AllergySchema,
  ClinicVisitSchema,
  HealthIncidentSchema,
  ImmunisationSchema,
  MedicationAdministrationSchema,
  MedicationOrderSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type AllergyInput,
  type AllergySeverity,
  type AllergyUpdateInput,
  type ClinicVisitCloseInput,
  type ClinicVisitOpenInput,
  type HealthIncidentInput,
  type ImmunisationInput,
  type InjuryLevel,
  type MedicationAdministrationInput,
  type MedicationOrderEndInput,
  type MedicationOrderInput,
  type PatientKind,
} from "@nexus/contracts";
import { keepWhilePaging, type PageAsked } from "../pages";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useScopedQuery, useServices } from "../query";

/**
 * M61 health centre reads (NEX-517) and writes (NEX-570). The server audits access to restricted health data.
 * Clinic visits and doses support offline writes through the outbox.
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

export function useClinicVisits(filters: ClinicVisitFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.clinicVisits(s, filters),
    (c, signal) => c.get("/clinic-visits", VisitPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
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

export function useAllergies(filters: AllergyFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.allergies(s, filters),
    (c, signal) => c.get("/allergies", AllergyPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useImmunisations(
  filters: { readonly learnerId?: string } & Partial<PageAsked> = {},
) {
  return useScopedQuery(
    (s) => queryKeys.m61.immunisations(s, filters),
    (c, signal) => c.get("/immunisations", ImmunisationPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useHealthIncidents(filters: HealthIncidentFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.incidents(s, filters),
    (c, signal) => c.get("/health-incidents", IncidentPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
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

export function useMedicationOrders(filters: MedicationOrderFilters & Partial<PageAsked> = {}) {
  return useScopedQuery(
    (s) => queryKeys.m61.medicationOrders(s, filters),
    (c, signal) => c.get("/medication-orders", OrderPage, { ...all, ...filters }, { signal }),
    true,
    undefined,
    keepWhilePaging(filters),
  );
}

export function useMedicationAdministrations(orderId: string | null = null) {
  const query = orderId === null ? all : { ...all, orderId };
  return useScopedQuery(
    (s) => queryKeys.m61.medicationAdministrations(s, orderId),
    (c, signal) => c.get("/medication-administrations", DosePage, query, { signal }),
  );
}

const visitPrefix = (s: KeyScope) => queryKeys.m61.clinicVisits(s, null).slice(0, -2);
const dosePrefix = (s: KeyScope) => queryKeys.m61.medicationAdministrations(s, null).slice(0, -1);
const orderPrefix = (s: KeyScope) => queryKeys.m61.medicationOrders(s, {}).slice(0, -1);
const allergyPrefix = (s: KeyScope) => queryKeys.m61.allergies(s, null).slice(0, -1);
const immunisationPrefix = (s: KeyScope) => queryKeys.m61.immunisations(s, null).slice(0, -1);
const incidentPrefix = (s: KeyScope) => queryKeys.m61.incidents(s, null).slice(0, -2);

type WriteRequest = { path: string; body: unknown };
type Prefix = (scope: KeyScope) => QueryKey;

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => WriteRequest,
  schema: Parser<R>,
  prefix: Prefix,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

function useHealthOutboxWrite<T, R>(
  operation: "clinicVisit.open" | "clinicVisit.close" | "medication.administer",
  request: (vars: T) => WriteRequest,
  schema: Parser<R>,
  prefix: Prefix,
) {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<T, R>({
    moduleId: "M61",
    operation,
    mergeRule: operation === "clinicVisit.close" ? "lww-audited" : "append-only",
    priority: "high",
    send: async (client, vars, key) => {
      const { path, body } = request(vars);
      const result = await client.send("POST", path, body, schema, {
        headers: idempotencyHeaders(key),
      });
      if (scope) await qc.invalidateQueries({ queryKey: prefix(scope) });
      return result;
    },
  });
}

export function useOpenClinicVisit() {
  return useHealthOutboxWrite(
    "clinicVisit.open",
    (body: ClinicVisitOpenInput) => ({ path: "/clinic-visits", body }),
    ClinicVisitSchema,
    visitPrefix,
  );
}

export function useCloseClinicVisit() {
  return useHealthOutboxWrite(
    "clinicVisit.close",
    ({ visitId, input }: { visitId: string; input: ClinicVisitCloseInput }) => ({
      path: `/clinic-visits/${encodeURIComponent(visitId)}/close`,
      body: input,
    }),
    ClinicVisitSchema,
    visitPrefix,
  );
}

export function useRecordDose() {
  return useHealthOutboxWrite(
    "medication.administer",
    (body: MedicationAdministrationInput) => ({ path: "/medication-administrations", body }),
    MedicationAdministrationSchema,
    dosePrefix,
  );
}

export function useAddMedicationOrder() {
  return useOnlineWrite(
    "POST",
    (body: MedicationOrderInput) => ({ path: "/medication-orders", body }),
    MedicationOrderSchema,
    orderPrefix,
  );
}

export function useEndMedicationOrder() {
  return useOnlineWrite(
    "POST",
    ({ orderId, input }: { orderId: string; input: MedicationOrderEndInput }) => ({
      path: `/medication-orders/${encodeURIComponent(orderId)}/end`,
      body: input,
    }),
    MedicationOrderSchema,
    orderPrefix,
  );
}

export function useAddAllergy() {
  return useOnlineWrite(
    "POST",
    (body: AllergyInput) => ({ path: "/allergies", body }),
    AllergySchema,
    allergyPrefix,
  );
}

export function useUpdateAllergy() {
  return useOnlineWrite(
    "PATCH",
    ({ allergyId, input }: { allergyId: string; input: AllergyUpdateInput }) => ({
      path: `/allergies/${encodeURIComponent(allergyId)}`,
      body: input,
    }),
    AllergySchema,
    allergyPrefix,
  );
}

export function useAddImmunisation() {
  return useOnlineWrite(
    "POST",
    (body: ImmunisationInput) => ({ path: "/immunisations", body }),
    ImmunisationSchema,
    immunisationPrefix,
  );
}

export function useReportHealthIncident() {
  return useOnlineWrite(
    "POST",
    (body: HealthIncidentInput) => ({ path: "/health-incidents", body }),
    HealthIncidentSchema,
    incidentPrefix,
  );
}

export * from "./m61-files";
