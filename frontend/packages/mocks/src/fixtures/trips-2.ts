import type { TripConsent, TripPayment, TripRollCall } from "@nexus/contracts";
import { GUARDIAN_RELATIONSHIPS } from "./families";
import { PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { TRIP, TRIP_CONSENT, TRIP_PAYMENT, TRIP_ROLL_CALL } from "./ids-stage6-trips";
import { GATE_STAFF } from "./visitors-gate";

/** M66 append-only consent and roll calls; consent carries a medical sharing flag only. */
const { littleSteps: LS, riverside: RV } = TENANT;

function guardian(tenantId: string, learnerPersonId: string): string {
  const relationship = GUARDIAN_RELATIONSHIPS.find(
    (row) => row.tenantId === tenantId && row.learnerPersonId === learnerPersonId,
  );
  if (!relationship) throw new Error("Missing guardian relationship for trip consent");
  return relationship.guardianPersonId;
}

export const TRIP_CONSENTS: readonly TripConsent[] = [
  {
    id: TRIP_CONSENT.ls.gardenGiven,
    tenantId: LS,
    tripId: TRIP.ls.garden,
    tripVersion: 1,
    learnerId: LEARNER.lsKavya,
    guardianPersonId: guardian(LS, PERSON.lsKavya),
    decision: "given",
    medicalNoteShared: true,
    at: "2026-11-27T09:00:00Z",
    signatureMethod: "portal_click",
    paperFileId: null,
  },
  {
    id: TRIP_CONSENT.ls.gardenWithdrawn,
    tenantId: LS,
    tripId: TRIP.ls.garden,
    tripVersion: 1,
    learnerId: LEARNER.lsKavya,
    guardianPersonId: guardian(LS, PERSON.lsKavya),
    decision: "withdrawn",
    medicalNoteShared: false,
    at: "2026-12-02T09:00:00Z",
    signatureMethod: "portal_click",
    paperFileId: null,
  },
  {
    id: TRIP_CONSENT.ls.gardenRefused,
    tenantId: LS,
    tripId: TRIP.ls.garden,
    tripVersion: 1,
    learnerId: LEARNER.lsRohan,
    guardianPersonId: guardian(LS, PERSON.lsRohan),
    decision: "refused",
    medicalNoteShared: false,
    at: "2026-11-28T09:00:00Z",
    signatureMethod: "otp",
    paperFileId: null,
  },
  {
    id: TRIP_CONSENT.rv.campOriginal,
    tenantId: RV,
    tripId: TRIP.rv.camp,
    tripVersion: 1,
    learnerId: LEARNER.rvMia,
    guardianPersonId: guardian(RV, PERSON.rvMia),
    decision: "given",
    medicalNoteShared: false,
    at: "2026-11-27T09:00:00Z",
    signatureMethod: "portal_click",
    paperFileId: null,
  },
  {
    id: TRIP_CONSENT.rv.campRevised,
    tenantId: RV,
    tripId: TRIP.rv.camp,
    tripVersion: 2,
    learnerId: LEARNER.rvMia,
    guardianPersonId: guardian(RV, PERSON.rvMia),
    decision: "given",
    medicalNoteShared: false,
    at: "2026-12-08T09:00:00Z",
    signatureMethod: "paper_scan",
    paperFileId: "file-trip-camp-consent",
  },
  {
    id: TRIP_CONSENT.rv.museumOliver,
    tenantId: RV,
    tripId: TRIP.rv.museum,
    tripVersion: 1,
    learnerId: LEARNER.rvOliver,
    guardianPersonId: guardian(RV, PERSON.rvOliver),
    decision: "given",
    medicalNoteShared: true,
    at: "2026-11-27T09:00:00Z",
    signatureMethod: "otp",
    paperFileId: null,
  },
  {
    id: TRIP_CONSENT.rv.museumLeo,
    tenantId: RV,
    tripId: TRIP.rv.museum,
    tripVersion: 1,
    learnerId: LEARNER.rvLeo,
    guardianPersonId: guardian(RV, PERSON.rvLeo),
    decision: "given",
    medicalNoteShared: false,
    at: "2026-11-28T09:00:00Z",
    signatureMethod: "portal_click",
    paperFileId: null,
  },
];

export const TRIP_PAYMENTS: readonly TripPayment[] = [
  {
    id: TRIP_PAYMENT.rv.museumOliver,
    tenantId: RV,
    tripId: TRIP.rv.museum,
    learnerId: LEARNER.rvOliver,
    amount: 1200,
    currency: "GBP",
    method: "online",
    walletEntryId: null,
    providerReference: "pay_test_trip_0001",
    waivedByStaffProfileId: null,
    at: "2026-11-29T09:00:00Z",
  },
  {
    id: TRIP_PAYMENT.rv.museumLeo,
    tenantId: RV,
    tripId: TRIP.rv.museum,
    learnerId: LEARNER.rvLeo,
    amount: 1200,
    currency: "GBP",
    method: "waived",
    walletEntryId: null,
    providerReference: null,
    waivedByStaffProfileId: GATE_STAFF.rvLead,
    at: "2026-11-29T09:00:00Z",
  },
];

export const TRIP_ROLL_CALLS: readonly TripRollCall[] = [
  {
    id: TRIP_ROLL_CALL.rv.entrance,
    tenantId: RV,
    tripId: TRIP.rv.museum,
    point: "Museum entrance",
    takenAt: "2026-12-12T10:00:00Z",
    takenByStaffProfileId: GATE_STAFF.rv,
    marks: [
      { learnerId: LEARNER.rvOliver, status: "present" },
      { learnerId: LEARNER.rvLeo, status: "missing" },
    ],
    clientId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c6d",
    deviceId: "dev-m66-rv-trip",
  },
  {
    id: TRIP_ROLL_CALL.rv.exit,
    tenantId: RV,
    tripId: TRIP.rv.museum,
    point: "Museum exit",
    takenAt: "2026-12-12T14:00:00Z",
    takenByStaffProfileId: GATE_STAFF.rvLead,
    marks: [
      { learnerId: LEARNER.rvOliver, status: "present" },
      { learnerId: LEARNER.rvLeo, status: "with_guardian" },
    ],
    clientId: "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d7e",
    deviceId: null,
  },
];
