import type {
  PracticalCompetency,
  PracticalKind,
  PracticalLogEntry,
  PracticalProgress,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION, TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  FACILITY_FILE as FF,
  PRACTICAL_COMPETENCY as PC,
  PRACTICAL_LOG as PL,
  PRACTICAL_LOG_CLIENT as PLC,
} from "./ids-stage5-facilities";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { ASSET } from "./ids-stage5-stock";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { riverside: RV, northbridge: NB, apex: AX } = TENANT;

const ORG = {
  [RV]: INSTITUTION.riversideSchool,
  [NB]: INSTITUTION.northbridge,
  [AX]: INSTITUTION.apex,
} as const;
type LabTenantId = keyof typeof ORG;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing employment ${employmentId}`);
  return row.staffProfileId;
}

function competency(
  id: string,
  tenantId: LabTenantId,
  code: string,
  title: string,
  kind: PracticalKind,
  requiredSignoffs: number,
  requiredHours: number | null,
): PracticalCompetency {
  return {
    id,
    tenantId,
    institutionId: ORG[tenantId],
    code,
    title,
    kind,
    requiredSignoffs,
    requiredHours,
    active: true,
    ...stamps,
  };
}

export const PRACTICAL_COMPETENCIES: readonly PracticalCompetency[] = [
  competency(
    PC.rvTitration,
    RV,
    "SCI-TITR-01",
    "Volumetric Titration Technique",
    "practical",
    2,
    null,
  ),
  competency(
    PC.nbClinical,
    NB,
    "HLT-VITAL-01",
    "Skills-Lab Vital Signs Assessment",
    "clinical",
    2,
    3,
  ),
  competency(
    PC.nbFlight,
    NB,
    "AVN-SIM-01",
    "Instrument Flight Simulator Navigation",
    "flight",
    2,
    3.5,
  ),
  competency(
    PC.axOptics,
    AX,
    "PHY-OPT-01",
    "Optical Bench Alignment Practical",
    "practical",
    1,
    1.5,
  ),
];

type LogDetails = Pick<PracticalLogEntry, "startedAt" | "endedAt" | "status" | "note"> &
  Partial<Pick<PracticalLogEntry, "assetId" | "evidenceFileIds" | "decidedAt" | "rejectionNote">>;

function practicalLog(
  key: keyof typeof PL,
  competencyId: string,
  learnerId: string,
  supervisorEmploymentId: string,
  details: LogDetails,
): PracticalLogEntry {
  const comp = PRACTICAL_COMPETENCIES.find((item) => item.id === competencyId);
  if (!comp) throw new Error(`Missing competency ${competencyId}`);
  return {
    id: PL[key],
    clientId: PLC[key],
    tenantId: comp.tenantId,
    competencyId,
    learnerId,
    assetId: null,
    supervisorStaffProfileId: staffId(supervisorEmploymentId),
    evidenceFileIds: [],
    decidedAt: null,
    rejectionNote: null,
    ...details,
    createdAt: details.endedAt,
    updatedAt: details.decidedAt ?? details.endedAt,
  };
}

/** Clinical notes are neutral skills-lab text — never patient names, IDs or record numbers (V-2). */
export const PRACTICAL_LOG_ENTRIES: readonly PracticalLogEntry[] = [
  practicalLog("rvOliver1", PC.rvTitration, LEARNER.rvOliver, STAFF.rvAmira, {
    startedAt: "2026-11-03T09:00:00Z",
    endedAt: "2026-11-03T10:30:00Z",
    note: "Standardised solution and recorded concordant burette readings.",
    evidenceFileIds: [FF.rvLabSheet1],
    status: "signed_off",
    decidedAt: "2026-11-03T11:00:00Z",
  }),
  practicalLog("rvOliver2", PC.rvTitration, LEARNER.rvOliver, STAFF.rvAmira, {
    startedAt: "2026-11-10T09:00:00Z",
    endedAt: "2026-11-10T10:30:00Z",
    note: "Repeated titration independently with indicator endpoint verification.",
    status: "signed_off",
    decidedAt: "2026-11-10T11:15:00Z",
  }),
  practicalLog("nbJordanClinical1", PC.nbClinical, LEARNER.nbJordan, STAFF.nbElena, {
    startedAt: "2026-11-04T14:00:00Z",
    endedAt: "2026-11-04T16:00:00Z",
    assetId: ASSET.nbCentrifuge,
    note: "Completed structured skills-lab checklist on training manikin.",
    evidenceFileIds: [FF.nbClinicalCheck],
    status: "signed_off",
    decidedAt: "2026-11-04T16:30:00Z",
  }),
  practicalLog("nbJordanClinical2", PC.nbClinical, LEARNER.nbJordan, STAFF.nbElena, {
    startedAt: "2026-11-11T14:00:00Z",
    endedAt: "2026-11-11T15:30:00Z",
    note: "Practised timed observation sequence on skills-lab simulator.",
    status: "submitted",
  }),
  practicalLog("nbSofiaFlight1", PC.nbFlight, LEARNER.nbSofia, STAFF.nbMarcus, {
    startedAt: "2026-11-05T15:00:00Z",
    endedAt: "2026-11-05T17:00:00Z",
    note: "Completed holding pattern and approach sequence in simulator.",
    evidenceFileIds: [FF.nbFlightLog1],
    status: "signed_off",
    decidedAt: "2026-11-05T17:30:00Z",
  }),
  practicalLog("nbSofiaFlight2", PC.nbFlight, LEARNER.nbSofia, STAFF.nbMarcus, {
    startedAt: "2026-11-08T15:00:00Z",
    endedAt: "2026-11-08T16:30:00Z",
    note: "Logged instrument navigation drill without briefing checklist sign-in.",
    status: "rejected",
    decidedAt: "2026-11-08T17:00:00Z",
    rejectionNote: "Pre-flight briefing log was missing; repeat drill under observation.",
  }),
  practicalLog("nbSofiaFlight3", PC.nbFlight, LEARNER.nbSofia, STAFF.nbMarcus, {
    startedAt: "2026-11-12T15:00:00Z",
    endedAt: "2026-11-12T16:30:00Z",
    note: "Repeated instrument approach and cross-country drill with full checklist.",
    evidenceFileIds: [FF.nbFlightLog2],
    status: "signed_off",
    decidedAt: "2026-11-12T17:00:00Z",
  }),
  practicalLog("axArunOptics1", PC.axOptics, LEARNER.axArun, STAFF.axMeena, {
    startedAt: "2026-11-09T05:00:00Z",
    endedAt: "2026-11-09T06:30:00Z",
    assetId: ASSET.axClassroom,
    note: "Aligned optical rail and measured focal length across three lenses.",
    evidenceFileIds: [FF.axOpticsSheet],
    status: "signed_off",
    decidedAt: "2026-11-09T07:00:00Z",
  }),
];

const MS_PER_HOUR = 60 * 60 * 1000;

function progressFor(competencyId: string, learnerId: string): PracticalProgress {
  const comp = PRACTICAL_COMPETENCIES.find((item) => item.id === competencyId);
  if (!comp) throw new Error(`Missing competency ${competencyId}`);
  const signed = PRACTICAL_LOG_ENTRIES.filter(
    (entry) =>
      entry.competencyId === competencyId &&
      entry.learnerId === learnerId &&
      entry.status === "signed_off",
  );
  const signedOffHours = signed.reduce(
    (sum, entry) => sum + (Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / MS_PER_HOUR,
    0,
  );
  return {
    competencyId,
    learnerId,
    requiredSignoffs: comp.requiredSignoffs,
    requiredHours: comp.requiredHours,
    signedOffCount: signed.length,
    signedOffHours,
    complete:
      signed.length >= comp.requiredSignoffs &&
      (comp.requiredHours === null || signedOffHours >= comp.requiredHours),
  };
}

export const PRACTICAL_PROGRESS: readonly PracticalProgress[] = [
  progressFor(PC.rvTitration, LEARNER.rvOliver),
  progressFor(PC.nbClinical, LEARNER.nbJordan),
  progressFor(PC.nbFlight, LEARNER.nbSofia),
  progressFor(PC.axOptics, LEARNER.axArun),
];
