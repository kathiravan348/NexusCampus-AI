import { describe, expect, it } from "vitest";
import {
  ResearchBudgetLineSchema,
  ResearchGrantInputSchema,
  ResearchGrantOutcomeInputSchema,
  ResearchGrantSchema,
  ResearchGrantSubmitInputSchema,
  ResearchProjectInputSchema,
  ResearchProjectSchema,
  ResearchProjectStatusInputSchema,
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

const projectInput = {
  clientId: "11111111-1111-4111-8111-111111111111",
  code: "RES/26-9",
  title: "Solar microgrid telemetry",
  summary: null,
  startOn: "2026-09-01",
  endOn: "2027-06-01",
  team: [principal, assistant],
  learnerIds: ["learner-1"],
};

describe("ResearchProjectInputSchema", () => {
  it("accepts a valid proposal", () => {
    expect(ResearchProjectInputSchema.parse(projectInput)).toEqual(projectInput);
  });

  it.each([
    ["extra keys", { extra: true }, undefined],
    ["a non-uuid clientId", { clientId: "not-a-uuid" }, "clientId"],
    [
      "two principal investigators",
      { team: [principal, { ...principal, staffProfileId: "s2" }] },
      "team",
    ],
    ["no principal investigator", { team: [assistant] }, "team"],
    [
      "duplicate team members",
      { team: [principal, { ...assistant, staffProfileId: "staff-1" }] },
      "team",
    ],
    ["duplicate learners", { learnerIds: ["learner-1", "learner-1"] }, "learnerIds"],
    ["endOn before startOn", { endOn: "2026-08-31" }, "endOn"],
  ])("rejects %s", (_label, changes, path) => {
    const res = ResearchProjectInputSchema.safeParse({ ...projectInput, ...changes });
    expect(res.success).toBe(false);
    if (!res.success && path) expect(res.error.issues[0]?.path[0]).toBe(path);
  });
});

describe("ResearchProjectStatusInputSchema", () => {
  it("accepts active/withdrawn with null endOn and completed with endOn", () => {
    expect(ResearchProjectStatusInputSchema.parse({ status: "active", endOn: null })).toEqual({
      status: "active",
      endOn: null,
    });
    expect(ResearchProjectStatusInputSchema.parse({ status: "withdrawn", endOn: null })).toEqual({
      status: "withdrawn",
      endOn: null,
    });
    expect(
      ResearchProjectStatusInputSchema.parse({ status: "completed", endOn: "2027-05-01" }),
    ).toEqual({ status: "completed", endOn: "2027-05-01" });
  });

  it.each([
    ["completed without endOn", { status: "completed", endOn: null }, "endOn"],
    ["active with endOn", { status: "active", endOn: "2027-05-01" }, "endOn"],
    ["withdrawn with endOn", { status: "withdrawn", endOn: "2027-05-01" }, "endOn"],
    ["extra keys", { status: "active", endOn: null, extra: true }, undefined],
  ])("rejects %s", (_label, value, path) => {
    const res = ResearchProjectStatusInputSchema.safeParse(value);
    expect(res.success).toBe(false);
    if (!res.success && path) expect(res.error.issues[0]?.path[0]).toBe(path);
  });
});

describe("ResearchGrant write input schemas", () => {
  const grantInput = {
    clientId: "22222222-2222-4222-8222-222222222222",
    projectId: project.id,
    sponsorName: "Example Research Foundation",
    currency: "USD",
    requestedAmount: 500_000,
  };
  const awardedOutcome = {
    outcome: "awarded" as const,
    awardedAmount: 400_000,
    awardedOn: "2026-10-01",
    startsOn: "2026-11-01",
    endsOn: "2027-11-01",
  };
  const declinedOutcome = {
    outcome: "declined" as const,
    awardedAmount: null,
    awardedOn: null,
    startsOn: null,
    endsOn: null,
  };

  it("accepts valid draft, submit and outcome inputs", () => {
    expect(ResearchGrantInputSchema.parse(grantInput)).toEqual(grantInput);
    expect(ResearchGrantSubmitInputSchema.parse({ sponsorReference: null })).toEqual({
      sponsorReference: null,
    });
    expect(ResearchGrantSubmitInputSchema.parse({ sponsorReference: "REF-1" })).toEqual({
      sponsorReference: "REF-1",
    });
    expect(ResearchGrantOutcomeInputSchema.parse(awardedOutcome)).toEqual(awardedOutcome);
    expect(ResearchGrantOutcomeInputSchema.parse(declinedOutcome)).toEqual(declinedOutcome);
  });

  it("rejects invalid grant draft, submit and outcome inputs", () => {
    expect(ResearchGrantInputSchema.safeParse({ ...grantInput, requestedAmount: 0 }).success).toBe(
      false,
    );
    expect(ResearchGrantInputSchema.safeParse({ ...grantInput, extra: true }).success).toBe(false);
    expect(ResearchGrantSubmitInputSchema.safeParse({ sponsorReference: "   " }).success).toBe(
      false,
    );
    expect(
      ResearchGrantOutcomeInputSchema.safeParse({
        ...awardedOutcome,
        endsOn: awardedOutcome.startsOn,
      }).success,
    ).toBe(false);
    for (const field of ["awardedAmount", "awardedOn", "startsOn", "endsOn"] as const) {
      expect(
        ResearchGrantOutcomeInputSchema.safeParse({ ...awardedOutcome, [field]: null }).success,
      ).toBe(false);
      expect(
        ResearchGrantOutcomeInputSchema.safeParse({
          ...declinedOutcome,
          [field]: awardedOutcome[field],
        }).success,
      ).toBe(false);
    }
  });
});
