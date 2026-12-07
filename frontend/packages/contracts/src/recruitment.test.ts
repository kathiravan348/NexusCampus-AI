import { describe, expect, it } from "vitest";
import {
  ApplicantSchema,
  ApplicantStageMoveInputSchema,
  CvScreeningDecisionInputSchema,
  CvScreeningSuggestionSchema,
  InterviewOutcomeInputSchema,
  InterviewSchema,
  JobPostSchema,
  OfferResponseInputSchema,
  OfferSchema,
} from "./recruitment";

const T0 = "2026-09-01T09:00:00Z";
const T1 = "2026-09-02T10:00:00Z";
const T2 = "2026-09-03T11:00:00Z";
const SHA = "a".repeat(64);
const TEN_MIB = 10 * 1024 * 1024;

const jobPostBase = {
  id: "jp_1",
  tenantId: "t_1",
  positionId: "pos_1",
  title: "Mathematics Teacher",
  description: "Teach secondary mathematics and mentor homeroom learners.",
  closesOn: "2026-10-15",
  status: "draft" as const,
  publishedAt: null as string | null,
  channels: [{ providerKey: "careers_site", externalId: "ext-101" }],
  aiDrafted: false,
  createdAt: T0,
  updatedAt: T1,
};

const applicantBase = {
  id: "app_1",
  tenantId: "t_1",
  jobPostId: "jp_1",
  fullName: "Meera Nair",
  email: "meera.nair@example.edu",
  phone: "+919876543210" as string | null,
  source: "direct" as const,
  stage: "applied" as const,
  rejectionReason: null as
    "not_qualified" | "position_filled" | "failed_interview" | "other" | null,
  cv: { fileName: "meera-nair-cv.pdf", sizeBytes: 420_000, sha256: SHA },
  retainUntil: "2027-09-01",
  createdAt: T0,
  updatedAt: T1,
};

const suggestionBase = {
  id: "scr_1",
  tenantId: "t_1",
  applicantId: "app_1",
  aiGenerated: true as const,
  matchBand: "strong" as const,
  reasons: [
    { criterion: "Teaching degree", evidence: "B.Ed in Mathematics in education section." },
  ],
  biasCheckPassed: true,
  createdAt: T0,
  decision: "pending" as const,
  decidedByStaffProfileId: null as string | null,
  decidedAt: null as string | null,
};

const interviewBase = {
  id: "int_1",
  tenantId: "t_1",
  applicantId: "app_1",
  scheduledAt: T2,
  durationMinutes: 45,
  mode: "video" as const,
  panelStaffProfileIds: ["sp_1", "sp_2"],
  status: "scheduled" as const,
  scores: [] as { criterion: string; staffProfileId: string; score: number }[],
  recommendation: null as "hire" | "hold" | "reject" | null,
  notes: null as string | null,
  createdAt: T0,
  updatedAt: T1,
};

const offerBase = {
  id: "off_1",
  tenantId: "t_1",
  applicantId: "app_1",
  positionId: "pos_1",
  startDate: "2026-11-01",
  annualSalary: 120_000_000,
  currency: "INR",
  status: "draft" as const,
  sentAt: null as string | null,
  respondedAt: null as string | null,
  createdAt: T0,
  updatedAt: T1,
};

describe("JobPostSchema", () => {
  it("accepts a job post in each status", () => {
    expect(JobPostSchema.parse(jobPostBase).status).toBe("draft");
    expect(
      JobPostSchema.parse({
        ...jobPostBase,
        status: "published",
        publishedAt: T1,
        channels: [
          { providerKey: "careers_site", externalId: "ext-101" },
          { providerKey: "job_board_2", externalId: null },
        ],
        aiDrafted: true,
      }).status,
    ).toBe("published");
    expect(JobPostSchema.parse({ ...jobPostBase, status: "closed", publishedAt: T1 }).status).toBe(
      "closed",
    );
  });

  it("rejects extra keys, bad publishedAt, duplicate channels and reversed timestamps", () => {
    const bad = [
      { ...jobPostBase, extra: true },
      { ...jobPostBase, publishedAt: T1 },
      { ...jobPostBase, status: "published" },
      {
        ...jobPostBase,
        channels: [
          { providerKey: "careers_site", externalId: "1" },
          { providerKey: "careers_site", externalId: "2" },
        ],
      },
      { ...jobPostBase, channels: [{ providerKey: "Bad-Key", externalId: null }] },
      { ...jobPostBase, createdAt: T2, updatedAt: T1 },
    ];
    for (const row of bad) expect(() => JobPostSchema.parse(row)).toThrow();
  });
});

describe("ApplicantSchema", () => {
  it("accepts an applicant in each stage and a 10 MiB CV", () => {
    for (const stage of ["applied", "screening", "interview", "offer", "hired", "withdrawn"]) {
      expect(ApplicantSchema.parse({ ...applicantBase, stage }).stage).toBe(stage);
    }
    expect(
      ApplicantSchema.parse({
        ...applicantBase,
        phone: null,
        stage: "rejected",
        rejectionReason: "position_filled",
        cv: { fileName: "cv.pdf", sizeBytes: TEN_MIB, sha256: SHA },
      }).stage,
    ).toBe("rejected");
    expect(ApplicantSchema.parse({ ...applicantBase, cv: null }).cv).toBeNull();
  });

  it("rejects protected traits, extra keys, bad rejectionReason, 20 MiB CV and upper-case hash", () => {
    const bad = [
      { ...applicantBase, extra: 1 },
      { ...applicantBase, dateOfBirth: "1995-05-01" },
      { ...applicantBase, gender: "female" },
      { ...applicantBase, stage: "screening", rejectionReason: "other" },
      { ...applicantBase, stage: "rejected" },
      { ...applicantBase, cv: { fileName: "big.pdf", sizeBytes: 20 * 1024 * 1024, sha256: SHA } },
      { ...applicantBase, cv: { fileName: "cv.pdf", sizeBytes: 1024, sha256: "A".repeat(64) } },
      { ...applicantBase, cv: { fileName: "../cv.pdf", sizeBytes: 1024, sha256: SHA } },
      { ...applicantBase, cv: { ...applicantBase.cv, url: "https://example.com/cv.pdf" } },
      { ...applicantBase, createdAt: T2, updatedAt: T1 },
    ];
    for (const row of bad) expect(() => ApplicantSchema.parse(row)).toThrow();
  });
});

describe("CvScreeningSuggestionSchema", () => {
  it("accepts pending and decided suggestions", () => {
    expect(CvScreeningSuggestionSchema.parse(suggestionBase).decision).toBe("pending");
    expect(
      CvScreeningSuggestionSchema.parse({
        ...suggestionBase,
        matchBand: "partial",
        decision: "accepted",
        decidedByStaffProfileId: "sp_1",
        decidedAt: T1,
      }).decision,
    ).toBe("accepted");
    expect(
      CvScreeningSuggestionSchema.parse({
        ...suggestionBase,
        matchBand: "weak",
        biasCheckPassed: false,
        decision: "overridden",
        decidedByStaffProfileId: "sp_2",
        decidedAt: T0,
      }).decision,
    ).toBe("overridden");
  });

  it("rejects extra keys, decided without person/time, 0 reasons and bad timestamps", () => {
    const bad = [
      { ...suggestionBase, extra: true },
      { ...suggestionBase, aiGenerated: false },
      { ...suggestionBase, decision: "accepted", decidedByStaffProfileId: null, decidedAt: T1 },
      {
        ...suggestionBase,
        decision: "overridden",
        decidedByStaffProfileId: "sp_1",
        decidedAt: null,
      },
      { ...suggestionBase, decidedByStaffProfileId: "sp_1" },
      { ...suggestionBase, reasons: [] },
      {
        ...suggestionBase,
        createdAt: T2,
        decision: "accepted",
        decidedByStaffProfileId: "sp_1",
        decidedAt: T1,
      },
    ];
    for (const row of bad) expect(() => CvScreeningSuggestionSchema.parse(row)).toThrow();
  });
});

describe("InterviewSchema", () => {
  it("accepts scheduled, done, cancelled and no_show interviews", () => {
    expect(InterviewSchema.parse(interviewBase).status).toBe("scheduled");
    expect(
      InterviewSchema.parse({
        ...interviewBase,
        status: "done",
        scores: [
          { criterion: "Subject depth", staffProfileId: "sp_1", score: 5 },
          { criterion: "Subject depth", staffProfileId: "sp_2", score: 4 },
          { criterion: "Classroom clarity", staffProfileId: "sp_1", score: 5 },
        ],
        recommendation: "hire",
        notes: "Strong lesson demonstration.",
      }).status,
    ).toBe("done");
    expect(InterviewSchema.parse({ ...interviewBase, status: "cancelled" }).status).toBe(
      "cancelled",
    );
    expect(InterviewSchema.parse({ ...interviewBase, status: "no_show" }).status).toBe("no_show");
  });

  it("rejects extra keys, scores when scheduled, outside scorer, score 6 and bad recommendation", () => {
    const done = { ...interviewBase, status: "done", recommendation: "hire" };
    const bad = [
      { ...interviewBase, extra: true },
      { ...interviewBase, emotion: "calm" },
      { ...interviewBase, scores: [{ criterion: "Clarity", staffProfileId: "sp_1", score: 4 }] },
      { ...done, scores: [{ criterion: "Clarity", staffProfileId: "sp_outside", score: 4 }] },
      { ...done, scores: [{ criterion: "Clarity", staffProfileId: "sp_1", score: 6 }] },
      {
        ...done,
        scores: [
          { criterion: "Clarity", staffProfileId: "sp_1", score: 4 },
          { criterion: "Clarity", staffProfileId: "sp_1", score: 5 },
        ],
      },
      { ...interviewBase, status: "done" },
      { ...interviewBase, recommendation: "hire" },
      { ...interviewBase, createdAt: T2, updatedAt: T1 },
    ];
    for (const row of bad) expect(() => InterviewSchema.parse(row)).toThrow();
  });
});

describe("OfferSchema", () => {
  it("accepts an offer in each status", () => {
    expect(OfferSchema.parse(offerBase).status).toBe("draft");
    expect(OfferSchema.parse({ ...offerBase, status: "sent", sentAt: T1 }).status).toBe("sent");
    expect(
      OfferSchema.parse({ ...offerBase, status: "accepted", sentAt: T1, respondedAt: T2 }).status,
    ).toBe("accepted");
    expect(
      OfferSchema.parse({ ...offerBase, status: "declined", sentAt: T1, respondedAt: T1 }).status,
    ).toBe("declined");
    expect(OfferSchema.parse({ ...offerBase, status: "withdrawn", sentAt: T1 }).status).toBe(
      "withdrawn",
    );
  });

  it("rejects extra keys, respondedAt on sent, salary 0 and bad timestamps", () => {
    const bad = [
      { ...offerBase, extra: true },
      { ...offerBase, status: "sent", sentAt: T1, respondedAt: T2 },
      { ...offerBase, annualSalary: 0 },
      { ...offerBase, sentAt: T1 },
      { ...offerBase, status: "sent" },
      { ...offerBase, status: "accepted", sentAt: T1 },
      { ...offerBase, status: "accepted", sentAt: T2, respondedAt: T1 },
      { ...offerBase, createdAt: T2, updatedAt: T1 },
    ];
    for (const row of bad) expect(() => OfferSchema.parse(row)).toThrow();
  });
});

describe("recruitment write input schemas", () => {
  it("validates ApplicantStageMoveInputSchema", () => {
    for (const stage of ["screening", "interview", "offer", "hired", "withdrawn"] as const) {
      expect(ApplicantStageMoveInputSchema.parse({ stage, rejectionReason: null }).stage).toBe(
        stage,
      );
    }
    expect(
      ApplicantStageMoveInputSchema.parse({ stage: "rejected", rejectionReason: "not_qualified" }),
    ).toEqual({ stage: "rejected", rejectionReason: "not_qualified" });

    const bad = [
      { stage: "applied", rejectionReason: null },
      { stage: "rejected", rejectionReason: null },
      { stage: "rejected" },
      { stage: "screening", rejectionReason: "other" },
      { stage: "screening", rejectionReason: null, extra: true },
    ];
    for (const row of bad) expect(() => ApplicantStageMoveInputSchema.parse(row)).toThrow();
  });

  it("validates CvScreeningDecisionInputSchema and OfferResponseInputSchema", () => {
    expect(CvScreeningDecisionInputSchema.parse({ decision: "accepted" }).decision).toBe(
      "accepted",
    );
    expect(CvScreeningDecisionInputSchema.parse({ decision: "overridden" }).decision).toBe(
      "overridden",
    );
    for (const row of [{ decision: "pending" }, { decision: "accepted", extra: 1 }, {}]) {
      expect(() => CvScreeningDecisionInputSchema.parse(row)).toThrow();
    }

    expect(OfferResponseInputSchema.parse({ status: "accepted" }).status).toBe("accepted");
    expect(OfferResponseInputSchema.parse({ status: "declined" }).status).toBe("declined");
    for (const row of [
      { status: "draft" },
      { status: "sent" },
      { status: "withdrawn" },
      { status: "accepted", extra: 1 },
      {},
    ]) {
      expect(() => OfferResponseInputSchema.parse(row)).toThrow();
    }
  });

  it("validates InterviewOutcomeInputSchema", () => {
    const score = { criterion: "Subject depth", staffProfileId: "sp_1", score: 5 };
    expect(
      InterviewOutcomeInputSchema.parse({ status: "done", scores: [], recommendation: "hold" }),
    ).toEqual({ status: "done", scores: [], recommendation: "hold" });
    expect(
      InterviewOutcomeInputSchema.parse({
        status: "done",
        scores: [score],
        recommendation: "hire",
      }),
    ).toEqual({ status: "done", scores: [score], recommendation: "hire" });
    for (const status of ["cancelled", "no_show"] as const) {
      expect(
        InterviewOutcomeInputSchema.parse({ status, scores: [], recommendation: null }),
      ).toEqual({ status, scores: [], recommendation: null });
    }

    const bad = [
      { status: "scheduled", scores: [], recommendation: null },
      { status: "done", scores: [], recommendation: null },
      { status: "done", scores: [score] },
      { status: "cancelled", scores: [score], recommendation: null },
      { status: "no_show", scores: [], recommendation: "reject" },
      { status: "done", scores: [score, score], recommendation: "hire" },
      { status: "done", scores: [{ ...score, score: 6 }], recommendation: "hire" },
      { status: "done", scores: [], recommendation: "hire", notes: "private" },
      { status: "done", scores: [], recommendation: "hire", extra: true },
    ];
    for (const row of bad) expect(() => InterviewOutcomeInputSchema.parse(row)).toThrow();
  });
});
