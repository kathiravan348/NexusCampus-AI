import type { HealthIncident, MedicationAdministration, MedicationOrder } from "@nexus/contracts";
import { CAMPUS, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { EMERGENCY_EVENT } from "./ids-stage6-emergency";
import {
  CLINIC_VISIT,
  HEALTH_INCIDENT as H,
  MEDICATION_ADMINISTRATION as MA,
  MEDICATION_ORDER as MO,
} from "./ids-stage6-health";
import { GATE_STAFF as S } from "./visitors-gate";

/**
 * M61 medication orders, the append-only administration log and health incidents (NEX-514, D192 rule 2). A
 * correction is a new administration entry, never an edit. Oliver's storm incident links the M85 event and his visit.
 */

const { littleSteps: LS, riverside: RV, apex: AX, harmony: HM } = TENANT;

type OrderInput = Pick<
  MedicationOrder,
  | "id"
  | "tenantId"
  | "learnerId"
  | "name"
  | "dose"
  | "route"
  | "schedule"
  | "instructions"
  | "startsOn"
> &
  Partial<MedicationOrder> & { by: string };

function order({ by, ...input }: OrderInput): MedicationOrder {
  return {
    endsOn: null,
    consentFileId: null,
    storedAt: "Health centre cabinet",
    createdByStaffProfileId: by,
    createdAt: `${input.startsOn}T04:00:00Z`,
    updatedAt: `${input.startsOn}T04:00:00Z`,
    ...input,
  };
}

export const MEDICATION_ORDERS: readonly MedicationOrder[] = [
  order({
    id: MO.rvMiaInhaler,
    tenantId: RV,
    learnerId: LEARNER.rvMia,
    name: "Reliever inhaler",
    dose: "2 puffs",
    route: "inhaled",
    schedule: "as_needed",
    instructions: "When wheezing or short of breath; tell the guardian after use.",
    startsOn: "2026-09-02",
    consentFileId: "file-rv-mia-inhaler-consent",
    storedAt: "Learner carries; spare in the health centre",
    by: S.rvLead,
  }),
  order({
    id: MO.axDivyaDailyEnded,
    tenantId: AX,
    learnerId: LEARNER.axDivya,
    name: "Antibiotic course",
    dose: "5 ml",
    route: "oral",
    schedule: "daily",
    instructions: "Once a day at lunch for five days.",
    startsOn: "2026-11-16",
    endsOn: "2026-11-20",
    by: S.ax,
  }),
  order({
    id: MO.hmChloeAntihistamine,
    tenantId: HM,
    learnerId: LEARNER.hmChloe,
    name: "Antihistamine",
    dose: "1 tablet",
    route: "oral",
    schedule: "as_needed",
    instructions: "For a mild allergic reaction; call the guardian.",
    startsOn: "2026-09-05",
    by: S.hm,
  }),
];

const clientId = (n: number) => `9d3b${String(n).padStart(4, "0")}-8e4f-4a5b-9c6d-3f4a5b6c7d8e`;

const dose = (
  id: string,
  tenantId: string,
  orderId: string,
  givenAt: string,
  outcome: MedicationAdministration["outcome"],
  note: string | null,
  n: number,
  by: string,
): MedicationAdministration => ({
  id,
  tenantId,
  orderId,
  givenAt,
  outcome,
  note,
  givenByStaffProfileId: by,
  clientId: clientId(n),
  deviceId: n % 2 === 0 ? `dev-clinic-${tenantId}` : null,
});

export const MEDICATION_ADMINISTRATIONS: readonly MedicationAdministration[] = [
  dose(MA.rvMiaGiven, RV, MO.rvMiaInhaler, "2026-10-21T09:40:00Z", "given", null, 1, S.rvLead),
  dose(
    MA.rvMiaRefused,
    RV,
    MO.rvMiaInhaler,
    "2026-11-30T13:10:00Z",
    "refused",
    "Said she felt fine.",
    2,
    S.rvLead,
  ),
  dose(MA.axDivyaGiven, AX, MO.axDivyaDailyEnded, "2026-11-16T07:00:00Z", "given", null, 3, S.ax),
  dose(MA.axDivyaMissed, AX, MO.axDivyaDailyEnded, "2026-11-17T07:00:00Z", "missed", null, 4, S.ax),
  dose(
    MA.axDivyaMissedCorrected,
    AX,
    MO.axDivyaDailyEnded,
    "2026-11-17T07:35:00Z",
    "given",
    "Correction: given late after the class trip.",
    5,
    S.ax,
  ),
  dose(
    MA.hmChloeNotAvailable,
    HM,
    MO.hmChloeAntihistamine,
    "2026-12-11T05:20:00Z",
    "not_available",
    "Stock out; guardian brought a new pack.",
    6,
    S.hm,
  ),
];

type IncidentInput = Pick<
  HealthIncident,
  "id" | "tenantId" | "campusId" | "learnerId" | "occurredAt" | "place" | "description" | "injury"
> &
  Partial<HealthIncident> & { by: string };

function incident({ by, ...input }: IncidentInput): HealthIncident {
  return {
    emergencyEventId: null,
    clinicVisitId: null,
    guardianNotifiedAt: null,
    reportedByStaffProfileId: by,
    createdAt: input.occurredAt,
    ...input,
  };
}

export const HEALTH_INCIDENTS: readonly HealthIncident[] = [
  incident({
    id: H.rvOliverStorm,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    learnerId: LEARNER.rvOliver,
    occurredAt: "2026-12-03T09:45:00Z",
    place: "North stairwell",
    description: "Slipped on wet steps while moving to the main hall; grazed knee.",
    injury: "minor",
    emergencyEventId: EMERGENCY_EVENT.rvStorm,
    clinicVisitId: CLINIC_VISIT.rvOliverStorm,
    guardianNotifiedAt: "2026-12-03T10:20:00Z",
    by: S.rv,
  }),
  incident({
    id: H.lsIshaanBump,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    learnerId: LEARNER.lsIshaan,
    occurredAt: "2026-12-01T06:30:00Z",
    place: "Garden",
    description: "Bumped into another child; no mark, carried on playing.",
    injury: "none",
    by: S.ls,
  }),
  incident({
    id: H.hmEthanSprain,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    learnerId: LEARNER.hmEthan,
    occurredAt: "2026-12-09T08:05:00Z",
    place: "Sports hall",
    description: "Fell awkwardly during a relay; ankle pain.",
    injury: "needs_treatment",
    clinicVisitId: CLINIC_VISIT.hmEthanSprain,
    guardianNotifiedAt: "2026-12-09T08:25:00Z",
    by: S.hm,
  }),
];
