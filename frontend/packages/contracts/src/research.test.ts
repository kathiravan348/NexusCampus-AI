import { describe, expect, it } from "vitest";
import {
  ResearchBudgetLineSchema,
  ResearchGrantSchema,
  ResearchProjectSchema,
  type ResearchBudgetLine,
  type ResearchGrant,
  type ResearchProject,
} from "./research";

const timestamps = {
  createdAt: "2026-01-01T10:00:00.0001Z",
  updatedAt: "2026-01-01T10:00:00.0002Z",
};
const principal = { staffProfileId: "staff-1", role: "principal_investigator" } as const;
const assistant = { staffProfileId: "staff-2", role: "assistant" } as const;
const project: ResearchProject = {
  id: "project-1",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  code: "RES/26-1",
  title: "Campus energy study",
  summary: null,
  status: "active",
  startOn: "2026-02-01",
  endOn: null,
  team: [principal, assistant],
  learnerIds: ["learner-1"],
  ...timestamps,
};

const grant: ResearchGrant = {
  id: "grant-1",
  tenantId: project.tenantId,
  projectId: project.id,
  sponsorName: "Example Research Foundation",
  sponsorReference: null,
  providerKey: null,
  status: "drafting",
  currency: "INR",
  requestedAmount: 1_000_000,
  awardedAmount: null,
  submittedAt: null,
  awardedOn: null,
  startsOn: null,
  endsOn: null,
  agreementFileId: null,
  ...timestamps,
};
const submission = { submittedAt: timestamps.updatedAt };
const award = {
  awardedAmount: grant.requestedAmount,
  awardedOn: "2026-01-15",
  startsOn: "2026-02-01",
  endsOn: "2026-12-31",
};
const awardedGrant = { ...grant, ...submission, ...award, status: "awarded" } as const;

const budgetLine: ResearchBudgetLine = {
  id: "line-1",
  tenantId: grant.tenantId,
  grantId: grant.id,
  category: "equipment",
  label: "Power meters",
  currency: grant.currency,
  budgetAmount: 40_000,
  spentAmount: 30_000,
  ...timestamps,
};

describe("ResearchProjectSchema", () => {
  it.each(["proposed", "active", "completed", "withdrawn"])("accepts status %s", (status) => {
    const endOn = status === "completed" ? project.startOn : null;
    expect(ResearchProjectSchema.safeParse({ ...project, status, endOn }).success).toBe(true);
  });

  it.each([
    ["extra keys", { extra: true }],
    ["an extra team member key", { team: [{ ...principal, extra: true }] }],
    ["an invalid code", { code: "research_1" }],
    ["an end date before the start", { endOn: "2026-01-31" }],
    ["a completed project without an end date", { status: "completed" }],
    ["no principal investigator", { team: [assistant] }],
    ["two principal investigators", { team: [principal, { ...principal, staffProfileId: "s2" }] }],
    ["duplicate staff ids", { team: [principal, { ...assistant, staffProfileId: "staff-1" }] }],
    ["duplicate learner ids", { learnerIds: ["learner-1", "learner-1"] }],
    ["31 learners", { learnerIds: Array.from({ length: 31 }, (_, i) => `learner-${i}`) }],
    ["an update before creation", { updatedAt: "2026-01-01T10:00:00.00009Z" }],
  ])("rejects %s", (_label, changes) => {
    expect(ResearchProjectSchema.safeParse({ ...project, ...changes }).success).toBe(false);
  });
});

describe("ResearchGrantSchema", () => {
  it.each([
    ["drafting", {}],
    ["submitted", submission],
    ["declined", submission],
    ["awarded", { ...submission, ...award, providerKey: "sponsor_portal" }],
    ["closed", { ...submission, ...award, agreementFileId: "file-1" }],
  ])("accepts status %s", (status, changes) => {
    expect(ResearchGrantSchema.safeParse({ ...grant, ...changes, status }).success).toBe(true);
  });

  it.each(["awardedAmount", "awardedOn", "startsOn", "endsOn"] as const)(
    "requires %s when awarded and forbids it when declined",
    (field) => {
      const declinedGrant = { ...grant, ...submission, status: "declined" };
      expect(ResearchGrantSchema.safeParse({ ...awardedGrant, [field]: null }).success).toBe(false);
      expect(
        ResearchGrantSchema.safeParse({ ...declinedGrant, [field]: award[field] }).success,
      ).toBe(false);
    },
  );

  it.each([
    ["extra keys", { bankAccount: "example" }],
    ["an invalid provider key", { providerKey: "Sponsor-Portal" }],
    ["an award above the request", { awardedAmount: grant.requestedAmount + 1 }],
    ["a fractional award", { awardedAmount: 100.5 }],
    ["a missing submission time", { submittedAt: null }],
    ["a submission before creation", { submittedAt: "2026-01-01T10:00:00Z" }],
    ["an end date equal to the start", { endsOn: award.startsOn }],
    ["an end date before the start", { endsOn: "2026-01-31" }],
    ["an update before creation", { updatedAt: "2026-01-01T09:59:59Z" }],
  ])("rejects an awarded grant with %s", (_label, changes) => {
    expect(ResearchGrantSchema.safeParse({ ...awardedGrant, ...changes }).success).toBe(false);
  });

  it("rejects a submission time while drafting", () => {
    expect(ResearchGrantSchema.safeParse({ ...grant, ...submission }).success).toBe(false);
  });

  it("accepts equivalent UTC instants with different fractional precision", () => {
    const row = {
      ...awardedGrant,
      createdAt: "2026-01-01T10:00:00.000Z",
      submittedAt: "2026-01-01T10:00:00Z",
      updatedAt: "2026-01-01T10:00:00Z",
    };
    expect(ResearchGrantSchema.parse(row)).toEqual(row);
  });
});

describe("ResearchBudgetLineSchema", () => {
  it.each([0, 30_000, 40_001])("accepts spend of %i", (spentAmount) => {
    expect(ResearchBudgetLineSchema.safeParse({ ...budgetLine, spentAmount }).success).toBe(true);
  });

  it.each([
    ["extra keys", { extra: true }],
    ["negative spend", { spentAmount: -1 }],
    ["negative budget", { budgetAmount: -1 }],
    ["an invalid currency", { currency: "inr" }],
    ["an update before creation", { updatedAt: "2026-01-01T09:59:59Z" }],
  ])("rejects %s", (_label, changes) => {
    expect(ResearchBudgetLineSchema.safeParse({ ...budgetLine, ...changes }).success).toBe(false);
  });
});
