import type {
  PlacementApplication,
  PlacementDrive,
  PlacementOffer,
  Recruiter,
} from "@nexus/contracts";
import { TENANT } from "./ids";
import { LEARNER, PROGRAM } from "./ids-stage3";
import {
  PLACEMENT_APPLICATION,
  PLACEMENT_DRIVE,
  PLACEMENT_OFFER,
  RECRUITER,
} from "./ids-stage6-placement";
import { GATE_STAFF } from "./visitors-gate";

const { riverside: RV, northbridge: NB } = TENANT;
const createdAt = "2026-11-01T09:00:00Z";
const applicationAt = "2026-11-15T09:00:00Z";
const updatedAt = "2026-12-12T09:00:00Z";

export const RECRUITERS: readonly Recruiter[] = [
  {
    id: RECRUITER.rv.studio,
    tenantId: RV,
    name: "Fernwake Studio",
    sector: "Design",
    website: "https://example.com/studio",
    contactName: "Avery Fern",
    contactEmail: "studio@example.com",
    status: "active",
    createdAt,
  },
  {
    id: RECRUITER.rv.works,
    tenantId: RV,
    name: "Pebblewing Works",
    sector: "Engineering",
    website: null,
    contactName: "Robin Vale",
    contactEmail: "works@example.org",
    status: "blocked",
    createdAt,
  },
  {
    id: RECRUITER.nb.labs,
    tenantId: NB,
    name: "Cloudfern Labs",
    sector: "Technology",
    website: "https://example.com/labs",
    contactName: "Casey Birch",
    contactEmail: "labs@example.com",
    status: "active",
    createdAt,
  },
  {
    id: RECRUITER.nb.systems,
    tenantId: NB,
    name: "Starbrook Systems",
    sector: "Research",
    website: "https://example.com/systems",
    contactName: "Morgan Reed",
    contactEmail: "systems@example.org",
    status: "active",
    createdAt,
  },
];

const driveDefaults = { rounds: ["Aptitude test", "Interview"], createdAt, updatedAt };

export const PLACEMENT_DRIVES: readonly PlacementDrive[] = [
  {
    id: PLACEMENT_DRIVE.rv.careers,
    tenantId: RV,
    recruiterId: RECRUITER.rv.studio,
    title: "Careers exploration",
    roles: ["Design workshop"],
    mode: "on_campus",
    opensAt: "2026-11-10T09:00:00Z",
    closesAt: "2027-01-15T17:00:00Z",
    eligibility: {
      programmeIds: [PROGRAM.riverside],
      minGradePointBps: null,
      graduationYears: [2028, 2029],
      maxActiveBacklogs: null,
    },
    ...driveDefaults,
    ctcMin: null,
    ctcMax: null,
    currency: null,
    status: "open",
  },
  {
    id: PLACEMENT_DRIVE.rv.design,
    tenantId: RV,
    recruiterId: RECRUITER.rv.studio,
    title: "Creative pathways",
    roles: ["Portfolio workshop"],
    mode: "virtual",
    opensAt: "2027-01-20T09:00:00Z",
    closesAt: "2027-02-15T17:00:00Z",
    eligibility: {
      programmeIds: [PROGRAM.riverside],
      minGradePointBps: null,
      graduationYears: [2028, 2029],
      maxActiveBacklogs: null,
    },
    ...driveDefaults,
    ctcMin: null,
    ctcMax: null,
    currency: null,
    status: "draft",
  },
  {
    id: PLACEMENT_DRIVE.nb.graduate,
    tenantId: NB,
    recruiterId: RECRUITER.nb.labs,
    title: "Graduate technology drive",
    roles: ["Junior analyst"],
    mode: "on_campus",
    opensAt: "2026-11-10T09:00:00Z",
    closesAt: "2026-11-30T17:00:00Z",
    eligibility: {
      programmeIds: [PROGRAM.northbridge],
      minGradePointBps: 7500,
      graduationYears: [2027, 2028],
      maxActiveBacklogs: 0,
    },
    ...driveDefaults,
    ctcMin: 4500000,
    ctcMax: 6000000,
    currency: "USD",
    status: "completed",
  },
  {
    id: PLACEMENT_DRIVE.nb.research,
    tenantId: NB,
    recruiterId: RECRUITER.nb.systems,
    title: "Research careers drive",
    roles: ["Research assistant"],
    mode: "off_campus",
    opensAt: "2026-11-10T09:00:00Z",
    closesAt: "2026-12-10T17:00:00Z",
    eligibility: {
      programmeIds: [PROGRAM.northbridge],
      minGradePointBps: null,
      graduationYears: [2027, 2028],
      maxActiveBacklogs: null,
    },
    ...driveDefaults,
    ctcMin: null,
    ctcMax: null,
    currency: null,
    status: "closed",
  },
];

type ApplicationInput = Omit<PlacementApplication, "resumeFileId" | "createdAt" | "updatedAt">;

function application(input: ApplicationInput): PlacementApplication {
  return {
    ...input,
    resumeFileId: `file-resume-${input.learnerId.replace("lrn-", "")}`,
    createdAt: applicationAt,
    updatedAt,
  };
}

export const PLACEMENT_APPLICATIONS: readonly PlacementApplication[] = [
  application({
    id: PLACEMENT_APPLICATION.rv.oliver,
    tenantId: RV,
    driveId: PLACEMENT_DRIVE.rv.careers,
    learnerId: LEARNER.rvOliver,
    currentRound: 0,
    status: "applied",
    decidedByStaffProfileId: null,
  }),
  application({
    id: PLACEMENT_APPLICATION.rv.mia,
    tenantId: RV,
    driveId: PLACEMENT_DRIVE.rv.careers,
    learnerId: LEARNER.rvMia,
    currentRound: 0,
    status: "shortlisted",
    decidedByStaffProfileId: null,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.jordan,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.graduate,
    learnerId: LEARNER.nbJordan,
    currentRound: 2,
    status: "selected",
    decidedByStaffProfileId: GATE_STAFF.nb,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.sofia,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.graduate,
    learnerId: LEARNER.nbSofia,
    currentRound: 2,
    status: "selected",
    decidedByStaffProfileId: GATE_STAFF.nb,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.aiden,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.graduate,
    learnerId: LEARNER.nbAiden,
    currentRound: 2,
    status: "selected",
    decidedByStaffProfileId: GATE_STAFF.nb,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.nora,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.graduate,
    learnerId: LEARNER.nbNora,
    currentRound: 2,
    status: "selected",
    decidedByStaffProfileId: GATE_STAFF.nb,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.jordanResearch,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.research,
    learnerId: LEARNER.nbJordan,
    currentRound: 1,
    status: "in_rounds",
    decidedByStaffProfileId: null,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.sofiaResearch,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.research,
    learnerId: LEARNER.nbSofia,
    currentRound: 2,
    status: "not_selected",
    decidedByStaffProfileId: GATE_STAFF.nb,
  }),
  application({
    id: PLACEMENT_APPLICATION.nb.aidenResearch,
    tenantId: NB,
    driveId: PLACEMENT_DRIVE.nb.research,
    learnerId: LEARNER.nbAiden,
    currentRound: 0,
    status: "withdrawn",
    decidedByStaffProfileId: null,
  }),
];

type OfferInput = Pick<
  PlacementOffer,
  "id" | "applicationId" | "ctcAnnual" | "status" | "offerLetterFileId"
>;

function offer(input: OfferInput): PlacementOffer {
  return {
    ...input,
    tenantId: NB,
    role: "Junior analyst",
    currency: "USD",
    joiningOn: input.status === "revoked" ? null : "2027-07-01",
    respondedAt:
      input.status === "accepted" || input.status === "declined" ? "2026-12-16T09:00:00Z" : null,
    createdAt: "2026-12-13T09:00:00Z",
  };
}

export const PLACEMENT_OFFERS: readonly PlacementOffer[] = [
  offer({
    id: PLACEMENT_OFFER.nb.jordan,
    applicationId: PLACEMENT_APPLICATION.nb.jordan,
    ctcAnnual: 4800000,
    status: "offered",
    offerLetterFileId: "file-offer-nb-jordan",
  }),
  offer({
    id: PLACEMENT_OFFER.nb.sofia,
    applicationId: PLACEMENT_APPLICATION.nb.sofia,
    ctcAnnual: 5100000,
    status: "accepted",
    offerLetterFileId: "file-offer-nb-sofia",
  }),
  offer({
    id: PLACEMENT_OFFER.nb.aiden,
    applicationId: PLACEMENT_APPLICATION.nb.aiden,
    ctcAnnual: 5400000,
    status: "declined",
    offerLetterFileId: "file-offer-nb-aiden",
  }),
  offer({
    id: PLACEMENT_OFFER.nb.nora,
    applicationId: PLACEMENT_APPLICATION.nb.nora,
    ctcAnnual: 5700000,
    status: "revoked",
    offerLetterFileId: null,
  }),
];
