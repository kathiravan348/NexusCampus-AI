import type { FitnessRecord, TrainingAttendance, TrainingSession } from "@nexus/contracts";
import { TENANT } from "./ids";
import { LEARNER } from "./ids-stage3";
import {
  FITNESS_RECORD,
  SPORT_TEAM,
  TRAINING_ATTENDANCE as ATTENDANCE_ID,
  TRAINING_SESSION,
} from "./ids-stage6-sports";
import { GATE_STAFF } from "./visitors-gate";

/**
 * M65 training sessions, pitch-side attendance (L2, append-only) and restricted fitness records (NEX-546, D192
 * rules 1 and 2). Fitness notes stay neutral; no diagnosis, injury detail or learner comparison.
 */

const { riverside: RV, northbridge: NB, harmony: HM } = TENANT;

export const TRAINING_SESSIONS: readonly TrainingSession[] = [
  {
    id: TRAINING_SESSION.rv.football,
    tenantId: RV,
    teamId: SPORT_TEAM.rv.football,
    startsAt: "2026-12-10T15:30:00Z",
    durationMinutes: 60,
    focus: "Passing drills",
    coachStaffProfileId: GATE_STAFF.rv,
  },
  {
    id: TRAINING_SESSION.nb.basketball,
    tenantId: NB,
    teamId: SPORT_TEAM.nb.basketball,
    startsAt: "2026-12-11T17:00:00Z",
    durationMinutes: 90,
    focus: "Defensive footwork",
    coachStaffProfileId: GATE_STAFF.nb,
  },
  {
    id: TRAINING_SESSION.hm.badminton,
    tenantId: HM,
    teamId: SPORT_TEAM.hm.badminton,
    startsAt: "2026-12-12T08:00:00Z",
    durationMinutes: 75,
    focus: "Serve and net play",
    coachStaffProfileId: GATE_STAFF.hm,
  },
];

export const TRAINING_ATTENDANCE: readonly TrainingAttendance[] = [
  {
    id: ATTENDANCE_ID.rv.oliver,
    tenantId: RV,
    sessionId: TRAINING_SESSION.rv.football,
    learnerId: LEARNER.rvOliver,
    status: "present",
    clientId: "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    deviceId: "dev-m65-rv-pitch",
    recordedByStaffProfileId: GATE_STAFF.rv,
    at: "2026-12-10T15:34:00Z",
  },
  {
    id: ATTENDANCE_ID.rv.leoAbsent,
    tenantId: RV,
    sessionId: TRAINING_SESSION.rv.football,
    learnerId: LEARNER.rvLeo,
    status: "absent",
    clientId: "b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e",
    deviceId: null,
    recordedByStaffProfileId: GATE_STAFF.rv,
    at: "2026-12-10T15:35:00Z",
  },
  {
    id: ATTENDANCE_ID.rv.leoCorrection,
    tenantId: RV,
    sessionId: TRAINING_SESSION.rv.football,
    learnerId: LEARNER.rvLeo,
    status: "present",
    clientId: "c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f",
    deviceId: null,
    recordedByStaffProfileId: GATE_STAFF.rvLead,
    at: "2026-12-10T15:46:00Z",
  },
  {
    id: ATTENDANCE_ID.nb.jordan,
    tenantId: NB,
    sessionId: TRAINING_SESSION.nb.basketball,
    learnerId: LEARNER.nbJordan,
    status: "present",
    clientId: "d4e5f6a7-b8c9-4d0e-9f1a-3b4c5d6e7f8a",
    deviceId: null,
    recordedByStaffProfileId: GATE_STAFF.nb,
    at: "2026-12-11T17:04:00Z",
  },
  {
    id: ATTENDANCE_ID.nb.sofia,
    tenantId: NB,
    sessionId: TRAINING_SESSION.nb.basketball,
    learnerId: LEARNER.nbSofia,
    status: "excused",
    clientId: "e5f6a7b8-c9d0-4e1f-8a2b-4c5d6e7f8a9b",
    deviceId: null,
    recordedByStaffProfileId: GATE_STAFF.nb,
    at: "2026-12-11T17:05:00Z",
  },
  {
    id: ATTENDANCE_ID.hm.ethan,
    tenantId: HM,
    sessionId: TRAINING_SESSION.hm.badminton,
    learnerId: LEARNER.hmEthan,
    status: "injured",
    clientId: "f6a7b8c9-d0e1-4f2a-9b3c-5d6e7f8a9b0c",
    deviceId: null,
    recordedByStaffProfileId: GATE_STAFF.hm,
    at: "2026-12-12T08:06:00Z",
  },
];

export const FITNESS_RECORDS: readonly FitnessRecord[] = [
  {
    id: FITNESS_RECORD.rv.shuttleRun,
    tenantId: RV,
    learnerId: LEARNER.rvOliver,
    testName: "Shuttle run",
    value: 11.4,
    unit: "seconds",
    testedOn: "2026-12-08",
    notes: "Retest next term",
    recordedByStaffProfileId: GATE_STAFF.rv,
    createdAt: "2026-12-08T15:10:00Z",
  },
  {
    id: FITNESS_RECORD.nb.sitAndReach,
    tenantId: NB,
    learnerId: LEARNER.nbJordan,
    testName: "Sit and reach",
    value: 26,
    unit: "cm",
    testedOn: "2026-12-09",
    notes: null,
    recordedByStaffProfileId: GATE_STAFF.nb,
    createdAt: "2026-12-09T16:20:00Z",
  },
  {
    id: FITNESS_RECORD.hm.shuttleLevel,
    tenantId: HM,
    learnerId: LEARNER.hmChloe,
    testName: "Multi-stage shuttle",
    value: 7.5,
    unit: "level",
    testedOn: "2026-12-10",
    notes: "Baseline term check",
    recordedByStaffProfileId: GATE_STAFF.hm,
    createdAt: "2026-12-10T09:15:00Z",
  },
];
