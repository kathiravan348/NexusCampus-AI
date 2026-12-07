import type {
  CvMatchBand,
  CvScreeningDecision,
  CvScreeningReason,
  CvScreeningSuggestion,
  Interview,
  InterviewMode,
  InterviewRecommendation,
  InterviewScore,
  InterviewStatus,
  Offer,
  OfferStatus,
} from "@nexus/contracts";
import { PERSON as PER, TENANT } from "./ids";
import {
  APPLICANT as A,
  CV_SCREENING_SUGGESTION as S,
  INTERVIEW as I,
  OFFER as O,
  POSITION as P,
} from "./ids-stage5-people";
import { ROLE_PROFILES } from "./role-profiles";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const RV = TENANT.riverside;
const NB = TENANT.northbridge;

function staffId(tenantId: string, personId: string): string {
  const row = ROLE_PROFILES.find(
    (p) => p.tenantId === tenantId && p.personId === personId && p.kind === "staff",
  );
  if (!row) throw new Error(`Missing staff role profile for ${personId}`);
  return row.id;
}

const rvHelen = staffId(RV, PER.rvHelen);
const rvTom = staffId(RV, PER.rvTom);
const rvAmira = staffId(RV, PER.rvAmira);
const nbRobert = staffId(NB, PER.nbRobert);
const nbElena = staffId(NB, PER.nbElena);
const nbMarcus = staffId(NB, PER.nbMarcus);

const screen = (
  id: string,
  target: readonly [string, string],
  verdict: readonly [CvMatchBand, CvScreeningDecision, string | null, string | null],
  reasons: readonly CvScreeningReason[],
): CvScreeningSuggestion => ({
  id,
  tenantId: target[0],
  applicantId: target[1],
  aiGenerated: true,
  matchBand: verdict[0],
  reasons: [...reasons],
  biasCheckPassed: true,
  createdAt: CREATED_AT,
  decision: verdict[1],
  decidedByStaffProfileId: verdict[2],
  decidedAt: verdict[3],
});

/** AI CV screening suggestions: job criteria only, never protected traits (A-4, V-7). */
export const CV_SCREENING_SUGGESTIONS: readonly CvScreeningSuggestion[] = [
  screen(
    S.rvSamir,
    [RV, A.rvSamir],
    ["partial", "pending", null, null],
    [
      {
        criterion: "Subject qualification",
        evidence: "Holds a BSc in Mathematics and PGCE teaching certification.",
      },
      {
        criterion: "Classroom experience",
        evidence: "Two years teaching secondary mathematics; limited exam-year coursework.",
      },
    ],
  ),
  screen(
    S.rvHannah,
    [RV, A.rvHannah],
    ["strong", "accepted", rvHelen, "2026-09-12T10:15:00Z"],
    [
      {
        criterion: "Subject qualification",
        evidence: "Qualified teacher with six years delivering secondary science and mathematics.",
      },
      {
        criterion: "Assessment design",
        evidence: "Authored termly lab rubrics and moderated coursework across two year groups.",
      },
    ],
  ),
  screen(
    S.nbLucas,
    [NB, A.nbLucas],
    ["weak", "overridden", nbRobert, "2026-09-10T15:30:00Z"],
    [
      {
        criterion: "University lecturing",
        evidence: "Prior work is mainly in engineering lab instruction rather than lectures.",
      },
      {
        criterion: "Curriculum alignment",
        evidence: "Open-source algorithms teaching portfolio aligns with introductory CS modules.",
      },
    ],
  ),
  screen(
    S.nbMaya,
    [NB, A.nbMaya],
    ["strong", "accepted", nbElena, "2026-09-04T14:00:00Z"],
    [
      {
        criterion: "Research supervision",
        evidence: "Published peer-reviewed systems papers and mentored capstone project teams.",
      },
      {
        criterion: "Teaching delivery",
        evidence: "Led graduate seminars and undergraduate algorithm workshops.",
      },
    ],
  ),
];

const interview = (
  id: string,
  target: readonly [string, string],
  slot: readonly [string, number, InterviewMode, InterviewStatus],
  panelStaffProfileIds: readonly string[],
  outcome: readonly [readonly InterviewScore[], InterviewRecommendation | null, string | null],
): Interview => ({
  id,
  tenantId: target[0],
  applicantId: target[1],
  scheduledAt: slot[0],
  durationMinutes: slot[1],
  mode: slot[2],
  panelStaffProfileIds: [...panelStaffProfileIds],
  status: slot[3],
  scores: [...outcome[0]],
  recommendation: outcome[1],
  notes: outcome[2],
  ...stamps,
});

export const INTERVIEWS: readonly Interview[] = [
  interview(
    I.rvHannahScheduled,
    [RV, A.rvHannah],
    ["2026-10-08T09:30:00Z", 45, "in_person", "scheduled"],
    [rvHelen, rvTom],
    [[], null, null],
  ),
  interview(
    I.rvDavidDone,
    [RV, A.rvDavid],
    ["2026-09-18T11:00:00Z", 60, "video", "done"],
    [rvHelen, rvAmira],
    [
      [
        { criterion: "Lesson demonstration", staffProfileId: rvHelen, score: 5 },
        { criterion: "Curriculum knowledge", staffProfileId: rvAmira, score: 4 },
      ],
      "hire",
      "Clear sample lesson structure and practical lab examples.",
    ],
  ),
  interview(
    I.nbMayaDone,
    [NB, A.nbMaya],
    ["2026-09-11T14:00:00Z", 60, "in_person", "done"],
    [nbRobert, nbElena],
    [
      [
        { criterion: "Research presentation", staffProfileId: nbRobert, score: 5 },
        { criterion: "Seminar facilitation", staffProfileId: nbElena, score: 5 },
      ],
      "hire",
      "Strong seminar outline and structured student feedback approach.",
    ],
  ),
  interview(
    I.nbOwenNoShow,
    [NB, A.nbOwen],
    ["2026-09-14T15:00:00Z", 30, "phone", "no_show"],
    [nbElena],
    [[], null, "Applicant did not join the scheduled phone screen."],
  ),
  interview(
    I.nbNadiaCancelled,
    [NB, A.nbNadia],
    ["2026-09-22T16:00:00Z", 45, "video", "cancelled"],
    [nbRobert, nbMarcus],
    [[], null, "Follow-up campus meeting cancelled after offer was declined."],
  ),
];

const offer = (
  id: string,
  target: readonly [string, string, string],
  terms: readonly [string, number, string],
  state: readonly [OfferStatus, string | null, string | null],
): Offer => ({
  id,
  tenantId: target[0],
  applicantId: target[1],
  positionId: target[2],
  startDate: terms[0],
  annualSalary: terms[1],
  currency: terms[2],
  status: state[0],
  sentAt: state[1],
  respondedAt: state[2],
  ...stamps,
});

export const OFFERS: readonly Offer[] = [
  offer(
    O.rvHannahDraft,
    [RV, A.rvHannah, P.rvTeacher],
    ["2027-01-05", 4100000, "GBP"],
    ["draft", null, null],
  ),
  offer(
    O.rvDavidWithdrawn,
    [RV, A.rvDavid, P.rvTeacher],
    ["2027-01-05", 4200000, "GBP"],
    ["withdrawn", "2026-09-22T10:00:00Z", null],
  ),
  offer(
    O.rvDavidSent,
    [RV, A.rvDavid, P.rvTeacher],
    ["2027-01-05", 4350000, "GBP"],
    ["sent", "2026-09-25T10:00:00Z", null],
  ),
  offer(
    O.nbMayaAccepted,
    [NB, A.nbMaya, P.nbVisiting],
    ["2027-01-19", 7800000, "USD"],
    ["accepted", "2026-09-18T14:00:00Z", "2026-09-21T16:30:00Z"],
  ),
  offer(
    O.nbNadiaDeclined,
    [NB, A.nbNadia, P.nbLecturer],
    ["2027-01-19", 8400000, "USD"],
    ["declined", "2026-09-16T15:00:00Z", "2026-09-19T18:00:00Z"],
  ),
];
