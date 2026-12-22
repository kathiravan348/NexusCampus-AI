import { describe, expect, it } from "vitest";
import {
  EmployerReviewSchema,
  EmployerReviewInputSchema,
  InternshipInputSchema,
  InternshipPatchSchema,
  LogbookWeekInputSchema,
  LogbookReturnInputSchema,
  LogbookSummaryDecisionInputSchema,
  InternshipHoursSchema,
  InternshipSchema,
  LogbookEntrySchema,
  LogbookSummarySchema,
  type EmployerReview,
  type Internship,
  type LogbookEntry,
  type LogbookSummary,
} from "./internships";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const summer: Internship = {
  id: "in-1",
  tenantId: "ten-hm",
  learnerId: "lrn-1",
  kind: "internship",
  hostName: "Nilgiri Software Labs",
  recruiterId: "rc-1",
  role: "Backend engineering intern",
  supervisorName: "Team lead, payments",
  supervisorEmail: "payments-lead@nilgiri.example.com",
  mentorStaffProfileId: "sp-mentor",
  startsOn: "2027-05-17",
  endsOn: "2027-07-09",
  requiredHours: 320,
  credits: 4.5,
  stipendMonthly: 2_000_000,
  currency: "INR",
  status: "active",
  terminatedReason: null,
  createdAt: "2027-04-20T04:00:00Z",
  updatedAt: "2027-05-17T04:00:00Z",
};

const apprenticeship: Internship = {
  ...summer,
  id: "in-2",
  tenantId: "ten-rv",
  learnerId: "lrn-9",
  kind: "apprenticeship",
  hostName: "Riverside Auto Works",
  recruiterId: null,
  role: "Motor vehicle technician apprentice",
  startsOn: "2027-01-04",
  endsOn: "2028-06-30",
  requiredHours: 2400,
  credits: null,
  stipendMonthly: null,
  currency: null,
};

const approvedWeek: LogbookEntry = {
  id: "lb-1",
  tenantId: "ten-hm",
  internshipId: "in-1",
  weekStarting: "2027-05-17",
  tasks: "Set up the dev environment; fixed two failing payment tests.",
  learning: "How the team reviews code and runs migrations.",
  hours: 37.5,
  status: "approved",
  supervisorComment: null,
  approvedAt: "2027-05-22T10:00:00Z",
  clientId: "6f1c2b8e-7d9a-4c3e-9b1f-2a4d5e6f7a8b",
  deviceId: "dev-lrn-1-phone",
  createdAt: "2027-05-21T12:00:00Z",
  updatedAt: "2027-05-22T10:00:00Z",
};

const returnedWeek: LogbookEntry = {
  ...approvedWeek,
  id: "lb-2",
  weekStarting: "2027-05-24",
  hours: 40,
  status: "returned",
  supervisorComment: "Please list the tickets you worked on.",
  approvedAt: null,
  clientId: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  createdAt: "2027-05-28T12:00:00Z",
  updatedAt: "2027-05-29T09:00:00Z",
};

const finalReview: EmployerReview = {
  id: "er-1",
  tenantId: "ten-hm",
  internshipId: "in-1",
  stage: "final",
  ratings: [
    { criterion: "Technical skill", score: 4 },
    { criterion: "Communication", score: 5 },
    { criterion: "Reliability", score: 4 },
  ],
  comments: "Picked up the codebase quickly.",
  recommendHire: true,
  submittedVia: "portal_link",
  submittedAt: "2027-07-09T11:00:00Z",
};

const summary: LogbookSummary = {
  id: "ls-1",
  tenantId: "ten-hm",
  internshipId: "in-1",
  aiGenerated: true,
  fromWeek: "2027-05-17",
  toWeek: "2027-06-07",
  summary: "Four weeks on payment tests and a migration; hours steady at 37–40 a week.",
  reasons: ["Summarised from four submitted logbook weeks"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2027-06-12T04:00:00Z",
};

describe("internship contracts accept the M68 records", () => {
  it.each<[string, Schema, unknown]>([
    ["an HE summer internship with credits and stipend", InternshipSchema, summer],
    ["a VOC apprenticeship without credits or stipend", InternshipSchema, apprenticeship],
    ["an approved week", LogbookEntrySchema, approvedWeek],
    ["a returned week", LogbookEntrySchema, returnedWeek],
    ["a final review with three ratings", EmployerReviewSchema, finalReview],
    ["a pending summary", LogbookSummarySchema, summary],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("internship contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["extra keys", InternshipSchema, { ...summer, grade: "A" }],
    ["endsOn before startsOn", InternshipSchema, { ...summer, endsOn: "2027-05-16" }],
    ["a stipend without currency", InternshipSchema, { ...summer, currency: null }],
    ["2.3 credits", InternshipSchema, { ...summer, credits: 2.3 }],
    ["terminated without reason", InternshipSchema, { ...summer, status: "terminated" }],
    ["80.1 hours", LogbookEntrySchema, { ...approvedWeek, hours: 80.1 }],
    ["0.1 hours", LogbookEntrySchema, { ...approvedWeek, hours: 0.1 }],
    [
      "returned without a comment",
      LogbookEntrySchema,
      { ...returnedWeek, supervisorComment: null },
    ],
    ["approved without approvedAt", LogbookEntrySchema, { ...approvedWeek, approvedAt: null }],
    [
      "duplicate criteria",
      EmployerReviewSchema,
      { ...finalReview, ratings: [finalReview.ratings[0], finalReview.ratings[0]] },
    ],
    [
      "score 6",
      EmployerReviewSchema,
      { ...finalReview, ratings: [{ criterion: "Technical skill", score: 6 }] },
    ],
    ["toWeek before fromWeek", LogbookSummarySchema, { ...summary, toWeek: "2027-05-10" }],
    ["aiGenerated false", LogbookSummarySchema, { ...summary, aiGenerated: false }],
    [
      "an accepted summary without decider",
      LogbookSummarySchema,
      { ...summary, decision: "accepted", decidedAt: "2027-06-13T04:00:00Z" },
    ],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

it("validates strict write inputs", () => {
  const body = Object.fromEntries(
    Object.entries(summer).filter(
      ([key]) =>
        !["id", "tenantId", "status", "terminatedReason", "createdAt", "updatedAt"].includes(key),
    ),
  );
  expect(InternshipInputSchema.parse(body)).toEqual(body);
  expect(InternshipInputSchema.safeParse({ ...body, currency: null }).success).toBe(false);
  expect(InternshipPatchSchema.safeParse({}).success).toBe(false);
  expect(InternshipPatchSchema.safeParse({ status: "terminated" }).success).toBe(false);
  const week = {
    internshipId: approvedWeek.internshipId,
    weekStarting: approvedWeek.weekStarting,
    tasks: approvedWeek.tasks,
    learning: approvedWeek.learning,
    hours: approvedWeek.hours,
    clientId: approvedWeek.clientId,
    deviceId: approvedWeek.deviceId,
    submit: true,
  };
  expect(LogbookWeekInputSchema.parse(week)).toEqual(week);
  expect(LogbookWeekInputSchema.safeParse({ ...week, deviceId: null }).success).toBe(false);
  expect(LogbookReturnInputSchema.safeParse({ supervisorComment: "" }).success).toBe(false);
  const review = {
    stage: finalReview.stage,
    ratings: finalReview.ratings,
    comments: finalReview.comments,
    recommendHire: finalReview.recommendHire,
  };
  expect(EmployerReviewInputSchema.parse(review)).toEqual(review);
  expect(
    EmployerReviewInputSchema.safeParse({
      ...review,
      ratings: [review.ratings[0], review.ratings[0]],
    }).success,
  ).toBe(false);
  expect(LogbookSummaryDecisionInputSchema.safeParse({ decision: "edited" }).success).toBe(false);
  expect(
    LogbookSummaryDecisionInputSchema.safeParse({ decision: "accepted", summary: "text" }).success,
  ).toBe(false);
  expect(LogbookSummaryDecisionInputSchema.parse({ decision: "edited", summary: "text" })).toEqual({
    decision: "edited",
    summary: "text",
  });
});

it("validates strict hour totals", () => {
  const hours = {
    internshipId: "in-1",
    requiredHours: 200,
    approvedHours: 120.5,
    submittedHours: 0,
  };
  expect(InternshipHoursSchema.parse(hours)).toEqual(hours);
  for (const change of [{ approvedHours: -1 }, { submittedHours: 0.3 }, { learnerName: "Name" }])
    expect(InternshipHoursSchema.safeParse({ ...hours, ...change }).success).toBe(false);
});
