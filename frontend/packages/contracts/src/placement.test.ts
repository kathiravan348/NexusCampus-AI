import { describe, expect, it } from "vitest";
import {
  GuidanceSessionSchema,
  RecruiterInputSchema,
  RecruiterPatchSchema,
  PlacementDriveInputSchema,
  PlacementDrivePatchSchema,
  RoundResultInputSchema,
  PlacementApplicationInputSchema,
  PlacementOfferInputSchema,
  PlacementOfferResponseInputSchema,
  GuidanceSessionInputSchema,
  GuidanceSessionPatchSchema,
  ResumeReviewRequestInputSchema,
  JobMatchDecisionInputSchema,
  JobMatchSchema,
  PlacementApplicationSchema,
  PlacementDriveSchema,
  PlacementOfferSchema,
  RecruiterSchema,
  ResumeReviewSchema,
  type GuidanceSession,
  type JobMatch,
  type PlacementApplication,
  type PlacementDrive,
  type PlacementOffer,
  type Recruiter,
  type ResumeReview,
} from "./placement";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const recruiter: Recruiter = {
  id: "rc-1",
  tenantId: "ten-hm",
  name: "Nilgiri Software Labs",
  sector: "Information technology",
  website: "https://careers.nilgiri.example.com",
  contactName: "Campus Hiring Team",
  contactEmail: "campus@nilgiri.example.com",
  status: "active",
  createdAt: "2026-10-01T04:00:00Z",
};

const drive: PlacementDrive = {
  id: "pd-1",
  tenantId: "ten-hm",
  recruiterId: "rc-1",
  title: "Graduate engineer hiring 2027",
  roles: ["Graduate engineer", "Quality analyst"],
  mode: "on_campus",
  opensAt: "2026-12-01T04:00:00Z",
  closesAt: "2026-12-20T12:00:00Z",
  eligibility: {
    programmeIds: ["prg-btech-cse", "prg-btech-ece"],
    minGradePointBps: 6500,
    graduationYears: [2027],
    maxActiveBacklogs: 0,
  },
  rounds: ["Aptitude test", "Technical interview", "HR interview"],
  ctcMin: 60_000_000,
  ctcMax: 90_000_000,
  currency: "INR",
  status: "open",
  createdAt: "2026-11-20T04:00:00Z",
  updatedAt: "2026-12-01T04:00:00Z",
};

const applied: PlacementApplication = {
  id: "pa-1",
  tenantId: "ten-hm",
  driveId: "pd-1",
  learnerId: "lrn-1",
  resumeFileId: "file_resume-lrn-1.pdf",
  currentRound: 0,
  status: "applied",
  decidedByStaffProfileId: null,
  createdAt: "2026-12-02T04:00:00Z",
  updatedAt: "2026-12-02T04:00:00Z",
};

const offer: PlacementOffer = {
  id: "po-1",
  tenantId: "ten-hm",
  applicationId: "pa-3",
  role: "Graduate engineer",
  ctcAnnual: 75_000_000,
  currency: "INR",
  joiningOn: "2027-07-01",
  offerLetterFileId: "file_offer-pa-3.pdf",
  status: "accepted",
  respondedAt: "2026-12-18T06:00:00Z",
  createdAt: "2026-12-16T06:00:00Z",
};

const guidance: GuidanceSession = {
  id: "gs-1",
  tenantId: "ten-hm",
  learnerId: "lrn-1",
  counsellorStaffProfileId: "sp-career",
  at: "2026-11-25T08:00:00Z",
  topic: "Choosing between product and services companies",
  notes: "Interested in backend roles; wants to practise system design.",
  nextStep: "Mock technical interview next week",
};

const review: ResumeReview = {
  id: "rr-1",
  tenantId: "ten-hm",
  learnerId: "lrn-1",
  applicationId: "pa-1",
  aiGenerated: true,
  suggestions: [
    { section: "Projects", suggestion: "Say what you built and the result, with one number." },
    { section: "Skills", suggestion: "List the languages you used in your projects first." },
  ],
  reasons: ["The drive asks for backend skills that the projects section does not show."],
  createdAt: "2026-12-02T05:00:00Z",
};

const strongMatch: JobMatch = {
  id: "jm-1",
  tenantId: "ten-hm",
  learnerId: "lrn-1",
  driveId: "pd-1",
  aiGenerated: true,
  band: "strong",
  reasons: ["Programme is eligible", "Projects use the drive's main language"],
  decision: "shown",
  decidedByStaffProfileId: "sp-career",
  decidedAt: "2026-12-01T09:00:00Z",
  createdAt: "2026-12-01T05:00:00Z",
};

describe("placement contracts accept the M67 records", () => {
  it.each<[string, Schema, unknown]>([
    ["an IT recruiter", RecruiterSchema, recruiter],
    ["an open on-campus drive with eligibility and three rounds", PlacementDriveSchema, drive],
    ["an applied application", PlacementApplicationSchema, applied],
    [
      "a not-selected application with its decider",
      PlacementApplicationSchema,
      {
        ...applied,
        id: "pa-2",
        learnerId: "lrn-2",
        currentRound: 2,
        status: "not_selected",
        decidedByStaffProfileId: "sp-tpo",
        updatedAt: "2026-12-10T04:00:00Z",
      },
    ],
    ["an accepted offer", PlacementOfferSchema, offer],
    ["a guidance session", GuidanceSessionSchema, guidance],
    ["a résumé review", ResumeReviewSchema, review],
    ["a strong match shown to the learner", JobMatchSchema, strongMatch],
    [
      "a dismissed weak match",
      JobMatchSchema,
      { ...strongMatch, id: "jm-2", learnerId: "lrn-2", band: "weak", decision: "dismissed" },
    ],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("placement contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["a protected trait on a match", JobMatchSchema, { ...strongMatch, gender: "female" }],
    ["closesAt before opensAt", PlacementDriveSchema, { ...drive, closesAt: drive.opensAt }],
    ["ctcMin above ctcMax", PlacementDriveSchema, { ...drive, ctcMin: 95_000_000 }],
    ["a CTC without currency", PlacementDriveSchema, { ...drive, currency: null }],
    [
      "duplicate rounds",
      PlacementDriveSchema,
      { ...drive, rounds: ["Aptitude test", "Aptitude test"] },
    ],
    [
      "not_selected without a person",
      PlacementApplicationSchema,
      { ...applied, status: "not_selected" },
    ],
    ["accepted without respondedAt", PlacementOfferSchema, { ...offer, respondedAt: null }],
    [
      "11 suggestions",
      ResumeReviewSchema,
      { ...review, suggestions: Array.from({ length: 11 }, () => review.suggestions[0]) },
    ],
    ["6 reasons", JobMatchSchema, { ...strongMatch, reasons: Array(6).fill("Eligible") }],
    [
      "a decided match without decider",
      JobMatchSchema,
      { ...strongMatch, decidedByStaffProfileId: null },
    ],
    ["aiGenerated false", JobMatchSchema, { ...strongMatch, aiGenerated: false }],
    [
      "an http recruiter website",
      RecruiterSchema,
      { ...recruiter, website: "http://x.example.com" },
    ],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("placement write inputs", () => {
  it("accepts strict create inputs and partial patches", () => {
    const { name, sector, website, contactName, contactEmail } = recruiter;
    expect(
      RecruiterInputSchema.parse({ name, sector, website, contactName, contactEmail }),
    ).toBeTruthy();
    expect(RecruiterPatchSchema.parse({ status: "blocked" })).toEqual({ status: "blocked" });
    const {
      recruiterId,
      title,
      roles,
      mode,
      opensAt,
      closesAt,
      eligibility,
      rounds,
      ctcMin,
      ctcMax,
      currency,
    } = drive;
    const driveInput = {
      recruiterId,
      title,
      roles,
      mode,
      opensAt,
      closesAt,
      eligibility,
      rounds,
      ctcMin,
      ctcMax,
      currency,
    };
    expect(PlacementDriveInputSchema.parse(driveInput)).toEqual(driveInput);
    expect(PlacementDriveInputSchema.safeParse({ ...driveInput, closesAt: opensAt }).success).toBe(
      false,
    );
    expect(PlacementDrivePatchSchema.parse({ status: "open" })).toEqual({ status: "open" });
    expect(
      PlacementApplicationInputSchema.parse({
        driveId: applied.driveId,
        resumeFileId: applied.resumeFileId,
      }),
    ).toBeTruthy();
    expect(RoundResultInputSchema.parse({ outcome: "not_selected" })).toBeTruthy();
    expect(
      PlacementOfferInputSchema.parse({
        applicationId: offer.applicationId,
        role: offer.role,
        ctcAnnual: offer.ctcAnnual,
        currency: offer.currency,
        joiningOn: offer.joiningOn,
        offerLetterFileId: offer.offerLetterFileId,
      }),
    ).toBeTruthy();
    expect(PlacementOfferResponseInputSchema.parse({ response: "accepted" })).toBeTruthy();
    expect(
      GuidanceSessionInputSchema.parse({
        learnerId: guidance.learnerId,
        at: guidance.at,
        topic: guidance.topic,
        notes: guidance.notes,
        nextStep: guidance.nextStep,
      }),
    ).toBeTruthy();
    expect(GuidanceSessionPatchSchema.parse({ notes: null })).toEqual({ notes: null });
    expect(ResumeReviewRequestInputSchema.parse({ applicationId: null })).toBeTruthy();
    expect(JobMatchDecisionInputSchema.parse({ decision: "shown" })).toBeTruthy();
  });

  it.each([RecruiterPatchSchema, PlacementDrivePatchSchema, GuidanceSessionPatchSchema])(
    "rejects empty and unknown fields",
    (schema) => {
      expect(schema.safeParse({}).success).toBe(false);
      expect(schema.safeParse({ tenantId: "other" }).success).toBe(false);
    },
  );
  it("rejects injected actor, learner and AI decisions", () => {
    expect(
      RoundResultInputSchema.safeParse({
        outcome: "not_selected",
        decidedByStaffProfileId: "other",
      }).success,
    ).toBe(false);
    expect(
      PlacementApplicationInputSchema.safeParse({
        driveId: "drive",
        resumeFileId: "file",
        learnerId: "other",
      }).success,
    ).toBe(false);
    expect(JobMatchDecisionInputSchema.safeParse({ decision: "pending" }).success).toBe(false);
  });
});
