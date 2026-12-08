import { describe, expect, it } from "vitest";
import {
  AppraisalAiSuggestionSchema,
  AppraisalCycleSchema,
  AppraisalReviewSchema,
  PdCourseSchema,
  StaffCertificationSchema,
  StaffGoalSchema,
  StaffGoalStatusInputSchema,
  StaffObservationSchema,
} from "./appraisal";

const baseGoal = {
  id: "goal_sk_1",
  tenantId: "ten_sk",
  staffEmploymentId: "emp_trainer_1",
  appraisalCycleId: "acyc_sk_2026",
  title: "Lift studio practical completion rate above 90%",
  dueOn: "2026-12-15",
  status: "agreed" as const,
  createdAt: "2026-09-01T09:00:00Z",
  updatedAt: "2026-09-05T10:00:00Z",
};

const sharedObservation = {
  id: "obs_k12_1",
  tenantId: "ten_k12",
  observedStaffProfileId: "prof_teacher_1",
  observerStaffProfileId: "prof_hod_1",
  classGroupId: "cg_k12_7a",
  observedAt: "2026-10-12T08:30:00Z",
  focus: "Formative questioning in Year 7 Mathematics",
  ratings: [
    { criterion: "Wait time after questions", score: 4 },
    { criterion: "Differentiated prompts", score: 3 },
  ],
  comments: "Strong cold-call pacing; add one scaffolded check before pair work.",
  status: "shared" as const,
  sharedAt: "2026-10-12T12:00:00Z",
  acknowledgedAt: null,
  createdAt: "2026-10-12T09:30:00Z",
  updatedAt: "2026-10-12T12:00:00Z",
};

const heCycle = {
  id: "acyc_he_2026",
  tenantId: "ten_he",
  institutionId: "inst_he_1",
  name: "2026–27 Faculty Appraisal",
  startsOn: "2026-09-01",
  endsOn: "2027-06-30",
  selfReviewDueOn: "2027-04-30",
  managerReviewDueOn: "2027-05-31",
  status: "open" as const,
  createdAt: "2026-08-15T08:00:00Z",
  updatedAt: "2026-09-01T00:00:00Z",
};

const signedOffReview = {
  id: "arev_he_1",
  tenantId: "ten_he",
  appraisalCycleId: "acyc_he_2026",
  staffEmploymentId: "emp_he_lect_1",
  reviewerStaffProfileId: "prof_he_dean_1",
  selfComments: "Delivered two new lab modules and supervised four capstone projects.",
  managerComments: "Consistently strong teaching evaluations and mentoring.",
  overallRating: 5,
  status: "signed_off" as const,
  completedAt: "2027-05-20T14:00:00Z",
  signedOffAt: "2027-05-25T16:30:00Z",
  createdAt: "2026-09-02T09:00:00Z",
  updatedAt: "2027-05-25T16:30:00Z",
};

const onlinePdCourse = {
  id: "pdc_1",
  tenantId: "ten_k12",
  title: "Inclusive Classroom Assessment",
  provider: "National Teacher Academy",
  mode: "online" as const,
  hours: 12,
  startsOn: "2026-10-01",
  endsOn: "2026-11-15",
  createdAt: "2026-09-10T09:00:00Z",
  updatedAt: "2026-09-10T09:00:00Z",
};

const staffCertification = {
  id: "cert_1",
  tenantId: "ten_k12",
  staffProfileId: "prof_teacher_1",
  name: "Certificate in Inclusive Assessment",
  issuer: "National Teacher Academy",
  issuedOn: "2026-11-20",
  expiresOn: "2029-11-20",
  pdCourseId: "pdc_1",
  certificateFileId: "file_cert_01",
  createdAt: "2026-11-21T08:00:00Z",
  updatedAt: "2026-11-21T08:00:00Z",
};

const pendingObsSuggestion = {
  id: "aisug_obs_1",
  tenantId: "ten_k12",
  kind: "observation_summary" as const,
  observationId: "obs_k12_1",
  appraisalReviewId: null,
  aiGenerated: true as const,
  text: "Lesson showed strong questioning routines with one opportunity for mid-lesson checks.",
  suggestedPdCourseIds: [],
  reasons: ["Ratings averaged 3.5 across 2 rubric criteria", "Observer noted scaffolded check"],
  createdAt: "2026-10-12T12:05:00Z",
  decision: "pending" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

const pendingPdSuggestion = {
  id: "aisug_pd_1",
  tenantId: "ten_he",
  kind: "pd_suggestion" as const,
  observationId: null,
  appraisalReviewId: "arev_he_1",
  aiGenerated: true as const,
  text: "Recommend advanced assessment design workshop for next academic year.",
  suggestedPdCourseIds: ["pdc_1"],
  reasons: ["Review comments highlight interest in rubric calibration"],
  createdAt: "2027-05-20T14:10:00Z",
  decision: "pending" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

describe("M50 StaffGoalSchema", () => {
  it("excludes draft from status write inputs", () => {
    expect(StaffGoalStatusInputSchema.safeParse({ status: "draft" }).success).toBe(false);
  });
  it("accepts an SK trainer's agreed and achieved goals", () => {
    expect(StaffGoalSchema.parse(baseGoal).status).toBe("agreed");
    const achieved = StaffGoalSchema.parse({
      ...baseGoal,
      id: "goal_sk_2",
      appraisalCycleId: null,
      dueOn: null,
      status: "achieved",
    });
    expect(achieved.status).toBe("achieved");
  });

  it("rejects extra keys and updatedAt before createdAt", () => {
    for (const bad of [
      { ...baseGoal, extra: true },
      { ...baseGoal, updatedAt: "2026-08-31T23:59:59Z" },
    ]) {
      expect(() => StaffGoalSchema.parse(bad)).toThrow();
    }
  });
});

describe("M50 StaffObservationSchema", () => {
  it("accepts a K12 lesson observation when shared and when acknowledged", () => {
    expect(StaffObservationSchema.parse(sharedObservation).status).toBe("shared");
    const acked = StaffObservationSchema.parse({
      ...sharedObservation,
      status: "acknowledged",
      acknowledgedAt: "2026-10-13T09:00:00Z",
      updatedAt: "2026-10-13T09:00:00Z",
    });
    expect(acked.acknowledgedAt).toBe("2026-10-13T09:00:00Z");
  });

  it("rejects videoUrl, emotionScore, self-observation, bad ratings, and invalid timestamps", () => {
    for (const bad of [
      { ...sharedObservation, videoUrl: "https://example.com/v.mp4" },
      { ...sharedObservation, emotionScore: 0.9 },
      { ...sharedObservation, observerStaffProfileId: sharedObservation.observedStaffProfileId },
      { ...sharedObservation, ratings: [{ criterion: "Pacing", score: 5 }] },
      {
        ...sharedObservation,
        ratings: [
          { criterion: "Pacing", score: 3 },
          { criterion: "Pacing", score: 4 },
        ],
      },
      { ...sharedObservation, acknowledgedAt: "2026-10-12T13:00:00Z" },
      { ...sharedObservation, status: "acknowledged", acknowledgedAt: "2026-10-12T11:00:00Z" },
      { ...sharedObservation, status: "draft", sharedAt: "2026-10-12T12:00:00Z" },
      { ...sharedObservation, updatedAt: "2026-10-12T08:00:00Z" },
    ]) {
      expect(() => StaffObservationSchema.parse(bad)).toThrow();
    }
  });
});

describe("M50 AppraisalCycleSchema and AppraisalReviewSchema", () => {
  it("accepts an HE appraisal cycle and a signed-off review", () => {
    expect(AppraisalCycleSchema.parse(heCycle).status).toBe("open");
    expect(AppraisalReviewSchema.parse(signedOffReview).overallRating).toBe(5);
  });

  it("rejects invalid cycle bounds, out-of-range due dates, extra keys, and bad timestamps", () => {
    for (const bad of [
      { ...heCycle, endsOn: heCycle.startsOn },
      { ...heCycle, selfReviewDueOn: "2026-08-31" },
      { ...heCycle, managerReviewDueOn: "2027-07-01" },
      { ...heCycle, selfReviewDueOn: "2027-06-05", managerReviewDueOn: "2027-05-31" },
      { ...heCycle, extra: 1 },
      { ...heCycle, updatedAt: "2026-08-01T00:00:00Z" },
    ]) {
      expect(() => AppraisalCycleSchema.parse(bad)).toThrow();
    }
  });

  it("rejects incomplete ratings/timestamps on completed reviews and bad sign-off order", () => {
    for (const bad of [
      { ...signedOffReview, status: "completed", signedOffAt: null, overallRating: null },
      { ...signedOffReview, status: "completed", completedAt: null, signedOffAt: null },
      { ...signedOffReview, signedOffAt: "2027-05-19T14:00:00Z" },
      { ...signedOffReview, extra: "x" },
      { ...signedOffReview, updatedAt: "2026-09-01T00:00:00Z" },
    ]) {
      expect(() => AppraisalReviewSchema.parse(bad)).toThrow();
    }
  });
});

describe("M50 PdCourseSchema and StaffCertificationSchema", () => {
  it("accepts an online PD course and a certification with file id and expiry", () => {
    expect(PdCourseSchema.parse(onlinePdCourse).mode).toBe("online");
    expect(StaffCertificationSchema.parse(staffCertification).certificateFileId).toBe(
      "file_cert_01",
    );
  });

  it("rejects invalid dates, extra keys, and updatedAt before createdAt", () => {
    for (const bad of [
      { ...onlinePdCourse, endsOn: "2026-09-30" },
      { ...onlinePdCourse, extra: true },
      { ...onlinePdCourse, updatedAt: "2026-09-09T00:00:00Z" },
    ]) {
      expect(() => PdCourseSchema.parse(bad)).toThrow();
    }
    for (const bad of [
      { ...staffCertification, expiresOn: staffCertification.issuedOn },
      { ...staffCertification, url: "https://s3.example/x" },
      { ...staffCertification, updatedAt: "2026-11-20T00:00:00Z" },
    ]) {
      expect(() => StaffCertificationSchema.parse(bad)).toThrow();
    }
  });
});

describe("M50 AppraisalAiSuggestionSchema", () => {
  it("accepts pending and accepted suggestions of both kinds", () => {
    expect(AppraisalAiSuggestionSchema.parse(pendingObsSuggestion).decision).toBe("pending");
    expect(
      AppraisalAiSuggestionSchema.parse({
        ...pendingObsSuggestion,
        decision: "accepted",
        decidedByStaffProfileId: "prof_hod_1",
        decidedAt: "2026-10-12T12:15:00Z",
      }).decision,
    ).toBe("accepted");
    expect(AppraisalAiSuggestionSchema.parse(pendingPdSuggestion).suggestedPdCourseIds).toEqual([
      "pdc_1",
    ]);
    expect(
      AppraisalAiSuggestionSchema.parse({
        ...pendingPdSuggestion,
        decision: "accepted",
        decidedByStaffProfileId: "prof_he_dean_1",
        decidedAt: "2027-05-20T14:20:00Z",
      }).decision,
    ).toBe("accepted");
  });

  it("rejects course ids on obs summary, missing decider, 0 reasons, and mismatched refs", () => {
    for (const bad of [
      { ...pendingObsSuggestion, suggestedPdCourseIds: ["pdc_1"] },
      {
        ...pendingObsSuggestion,
        decision: "accepted",
        decidedByStaffProfileId: null,
        decidedAt: "2026-10-12T12:15:00Z",
      },
      {
        ...pendingPdSuggestion,
        decision: "rejected",
        decidedByStaffProfileId: "prof_he_dean_1",
        decidedAt: "2027-05-20T14:00:00Z",
      },
      { ...pendingObsSuggestion, reasons: [] },
      { ...pendingPdSuggestion, suggestedPdCourseIds: ["pdc_1", "pdc_1"] },
      { ...pendingObsSuggestion, appraisalReviewId: "arev_he_1" },
      { ...pendingObsSuggestion, extra: "nope" },
    ]) {
      expect(() => AppraisalAiSuggestionSchema.parse(bad)).toThrow();
    }
  });
});
