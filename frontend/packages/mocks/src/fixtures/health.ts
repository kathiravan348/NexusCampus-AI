import type { Allergy, ClinicVisit, Immunisation } from "@nexus/contracts";
import { CAMPUS, PERSON, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import { ALLERGY as A, CLINIC_VISIT as V, IMMUNISATION as I } from "./ids-stage6-health";
import { GATE_STAFF as S, learnerProfileOf } from "./visitors-gate";

/**
 * M61 clinic visits, allergies and immunisations (NEX-514, D192 rule 2). Fictional, short clinical text; health data
 * stays in M61 files only. Kavya's egg allergy matches her M13 flag. Medication and incidents: `-2`.
 */

const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

const clientId = (n: number) => `8c2a${String(n).padStart(4, "0")}-7d3e-4f4a-8b5c-2e3f4a5b6c7d`;

type VisitInput = Pick<ClinicVisit, "id" | "tenantId" | "campusId" | "arrivedAt" | "complaint"> &
  Partial<ClinicVisit> & { n: number; by: string; learner?: string; device?: boolean };

function visit({ n, by, learner, device = false, ...input }: VisitInput): ClinicVisit {
  return {
    patientKind: "learner",
    patientRefId: learner ? learnerProfileOf(learner) : by,
    leftAt: null,
    assessment: null,
    outcome: null,
    guardianNotifiedAt: null,
    seenByStaffProfileId: by,
    clientId: clientId(n),
    deviceId: device ? `dev-clinic-${input.tenantId}` : null,
    createdAt: input.arrivedAt,
    updatedAt: input.leftAt ?? input.arrivedAt,
    ...input,
  };
}

export const CLINIC_VISITS: readonly ClinicVisit[] = [
  visit({
    id: V.lsKavyaRash,
    tenantId: LS,
    campusId: CAMPUS.littleSteps,
    learner: PERSON.lsKavya,
    arrivedAt: "2026-11-24T05:10:00Z",
    leftAt: "2026-11-24T05:40:00Z",
    complaint: "Itchy rash on the arm after snack time",
    assessment: "Mild rash, no swelling; snack had no egg. Watched for 30 minutes.",
    outcome: "rested",
    n: 1,
    by: S.ls,
    device: true,
  }),
  visit({
    id: V.rvOliverStorm,
    tenantId: RV,
    campusId: CAMPUS.riversideNorth,
    learner: PERSON.rvOliver,
    arrivedAt: "2026-12-03T10:00:00Z",
    leftAt: "2026-12-03T10:45:00Z",
    complaint: "Grazed knee during the storm evacuation",
    assessment: "Graze cleaned and dressed.",
    outcome: "sent_home",
    guardianNotifiedAt: "2026-12-03T10:20:00Z",
    n: 2,
    by: S.rvLead,
    device: true,
  }),
  visit({
    id: V.rvStaffHeadache,
    tenantId: RV,
    campusId: CAMPUS.riversideSouth,
    patientKind: "staff",
    patientRefId: S.rv,
    arrivedAt: "2026-12-08T12:30:00Z",
    leftAt: "2026-12-08T12:50:00Z",
    complaint: "Headache",
    outcome: "returned_to_class",
    n: 3,
    by: S.rvLead,
  }),
  visit({
    id: V.nbSofiaOpen,
    tenantId: NB,
    campusId: CAMPUS.northbridge,
    learner: PERSON.nbSofia,
    arrivedAt: "2026-12-17T04:20:00Z",
    complaint: "Feeling dizzy before the lecture",
    n: 4,
    by: S.nb,
  }),
  visit({
    id: V.axVijayFever,
    tenantId: AX,
    campusId: CAMPUS.apex,
    learner: PERSON.axVijay,
    arrivedAt: "2026-11-27T06:00:00Z",
    leftAt: "2026-11-27T07:30:00Z",
    complaint: "காய்ச்சல்",
    assessment: "Temperature 38.4 °C. Referred to the family doctor.",
    outcome: "referred",
    n: 5,
    by: S.ax,
    device: true,
  }),
  visit({
    id: V.hmEthanSprain,
    tenantId: HM,
    campusId: CAMPUS.harmony,
    learner: PERSON.hmEthan,
    arrivedAt: "2026-12-09T08:15:00Z",
    leftAt: "2026-12-09T09:30:00Z",
    complaint: "Ankle pain after a fall in PE",
    assessment: "Possible sprain; X-ray advised.",
    outcome: "hospital",
    guardianNotifiedAt: "2026-12-09T08:25:00Z",
    n: 6,
    by: S.hm,
  }),
];

type AllergyInput = Pick<
  Allergy,
  "id" | "tenantId" | "learnerId" | "allergen" | "allergenTags" | "severity"
> &
  Partial<Allergy> & { by: string | null };

function allergy({ by, ...input }: AllergyInput): Allergy {
  return {
    reaction: null,
    emergencyPlanFileId: null,
    verifiedByStaffProfileId: by,
    createdAt: "2026-09-01T04:00:00Z",
    updatedAt: "2026-09-01T04:00:00Z",
    ...input,
  };
}

export const ALLERGIES: readonly Allergy[] = [
  allergy({
    id: A.lsKavyaEgg,
    tenantId: LS,
    learnerId: LEARNER.lsKavya,
    allergen: "Egg",
    allergenTags: ["eggs"],
    severity: "moderate",
    reaction: "Hives",
    by: S.ls,
  }),
  allergy({
    id: A.rvLeoPeanut,
    tenantId: RV,
    learnerId: LEARNER.rvLeo,
    allergen: "Peanut and tree nuts",
    allergenTags: ["peanuts", "tree_nuts"],
    severity: "anaphylaxis",
    reaction: "Swelling and breathing difficulty",
    emergencyPlanFileId: "file-rv-leo-allergy-plan",
    by: S.rvLead,
  }),
  allergy({
    id: A.nbJordanLatex,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    allergen: "Latex",
    allergenTags: [],
    severity: "mild",
    by: S.nb,
  }),
  allergy({
    id: A.hmChloeSesame,
    tenantId: HM,
    learnerId: LEARNER.hmChloe,
    allergen: "Sesame",
    allergenTags: ["sesame"],
    severity: "severe",
    by: null,
  }),
];

const immunisation = (
  id: string,
  tenantId: string,
  learnerId: string,
  vaccine: string,
  doseNumber: number,
  givenOn: string,
  source: Immunisation["source"],
  by: string,
): Immunisation => ({
  id,
  tenantId,
  learnerId,
  vaccine,
  doseNumber,
  givenOn,
  source,
  evidenceFileId: source === "clinic" ? null : `file-${id}`,
  recordedByStaffProfileId: by,
  createdAt: `${givenOn}T06:00:00Z`,
});

export const IMMUNISATIONS: readonly Immunisation[] = [
  immunisation(I.lsKavyaClinic, LS, LEARNER.lsKavya, "MMR", 1, "2026-10-14", "clinic", S.ls),
  immunisation(
    I.lsRohanGuardianRecord,
    LS,
    LEARNER.lsRohan,
    "DTaP",
    3,
    "2026-06-02",
    "guardian_record",
    S.ls,
  ),
  immunisation(
    I.hmEthanOutside,
    HM,
    LEARNER.hmEthan,
    "HPV",
    1,
    "2026-08-20",
    "outside_provider",
    S.hm,
  ),
];
