import { describe, expect, it } from "vitest";
import {
  CoverAssignmentSchema,
  CoverFairnessRuleSchema,
  CoverLoadSchema,
  CoverManualAssignInputSchema,
  CoverOverrideInputSchema,
  CoverProposalSchema,
  CoverRequestSchema,
  type CoverAssignment,
  type CoverFairnessRule,
  type CoverLoad,
  type CoverManualAssignInput,
  type CoverOverrideInput,
  type CoverProposal,
  type CoverRequest,
} from "./cover";

const baseRequest: CoverRequest = {
  id: "creq_01",
  tenantId: "t_01",
  institutionId: "inst_01",
  absentStaffProfileId: "rp_staff_01",
  staffLeaveRequestId: "slr_01",
  date: "2026-09-16",
  periods: [
    {
      timetableSlotId: "slot_01",
      classGroupId: "cg_01",
      subjectId: "subj_math",
      startsAt: "08:30",
      endsAt: "09:15",
    },
    {
      timetableSlotId: "slot_02",
      classGroupId: "cg_02",
      subjectId: null,
      startsAt: "09:20",
      endsAt: "10:05",
    },
  ],
  status: "open",
  createdAt: "2026-09-15T14:00:00Z",
  updatedAt: "2026-09-15T14:00:00Z",
};

const pendingProposal: CoverProposal = {
  id: "cprop_01",
  tenantId: "t_01",
  coverRequestId: "creq_01",
  timetableSlotId: "slot_01",
  proposedStaffProfileId: "rp_staff_02",
  aiGenerated: true,
  rank: 1,
  reasons: [
    { code: "free_period", detail: "No scheduled class between 08:30 and 09:15." },
    { code: "same_subject", detail: "Teaches Mathematics in the same department." },
    { code: "low_cover_load", detail: "1 cover period assigned this week (limit 5)." },
  ],
  createdAt: "2026-09-15T14:05:00Z",
  decision: "pending",
  chosenStaffProfileId: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

const proposalAssignment: CoverAssignment = {
  id: "casgn_01",
  tenantId: "t_01",
  coverRequestId: "creq_01",
  timetableSlotId: "slot_01",
  coverStaffProfileId: "rp_staff_02",
  assignedByStaffProfileId: "rp_coord_01",
  source: "proposal",
  coverProposalId: "cprop_01",
  status: "assigned",
  notifiedAt: "2026-09-15T14:15:00Z",
  createdAt: "2026-09-15T14:12:00Z",
  updatedAt: "2026-09-15T14:15:00Z",
};

const fairnessRule: CoverFairnessRule = {
  id: "cfr_01",
  tenantId: "t_01",
  institutionId: "inst_01",
  maxCoversPerWeek: 5,
  maxCoversPerDay: 2,
  protectedFreePeriodsPerDay: 1,
  excludeStaffProfileIds: ["rp_head_01", "rp_counselor_01"],
  active: true,
  effectiveFrom: "2026-08-01",
  createdAt: "2026-07-20T09:00:00Z",
  updatedAt: "2026-08-01T08:00:00Z",
};

const coverLoad: CoverLoad = {
  tenantId: "t_01",
  staffProfileId: "rp_staff_02",
  weekStart: "2026-09-14",
  covers: 2,
  minutes: 90,
};

describe("CoverRequestSchema", () => {
  it("accepts requests from leave and manual ones in each status", () => {
    for (const status of ["open", "partly_covered", "covered", "cancelled"] as const) {
      expect(CoverRequestSchema.safeParse({ ...baseRequest, status }).success).toBe(true);
      expect(
        CoverRequestSchema.safeParse({ ...baseRequest, staffLeaveRequestId: null, status }).success,
      ).toBe(true);
    }
  });

  it("rejects extra keys including absence reason (V-2)", () => {
    expect(CoverRequestSchema.safeParse({ ...baseRequest, reason: "Medical" }).success).toBe(false);
    expect(CoverRequestSchema.safeParse({ ...baseRequest, extra: true }).success).toBe(false);
  });

  it("rejects bad periods, times and timestamp order", () => {
    const first = baseRequest.periods[0]!;
    const tooMany = Array.from({ length: 13 }, (_, i) => ({
      ...first,
      timetableSlotId: `slot_${i}`,
    }));
    const badCases = [
      { ...baseRequest, periods: [] },
      { ...baseRequest, periods: tooMany },
      { ...baseRequest, periods: [first, first] },
      { ...baseRequest, periods: [{ ...first, endsAt: first.startsAt }] },
      { ...baseRequest, periods: [{ ...first, startsAt: "10:00", endsAt: "09:15" }] },
      { ...baseRequest, periods: [{ ...first, startsAt: "25:00" }] },
      { ...baseRequest, updatedAt: "2026-09-15T13:59:59Z" },
    ];
    for (const bad of badCases) {
      expect(CoverRequestSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("CoverProposalSchema", () => {
  it("accepts pending, accepted and overridden proposals", () => {
    const validCases = [
      pendingProposal,
      {
        ...pendingProposal,
        decision: "accepted",
        decidedByStaffProfileId: "rp_coord_01",
        decidedAt: "2026-09-15T14:10:00Z",
      },
      {
        ...pendingProposal,
        decision: "overridden",
        chosenStaffProfileId: "rp_staff_03",
        decidedByStaffProfileId: "rp_coord_01",
        decidedAt: "2026-09-15T14:10:00Z",
      },
    ];
    for (const valid of validCases) {
      expect(CoverProposalSchema.safeParse(valid).success).toBe(true);
    }
  });

  it("rejects duplicate reason codes, non-AI flag, bad rank and extra keys", () => {
    const badCases = [
      {
        ...pendingProposal,
        reasons: [
          { code: "free_period", detail: "Free period 1." },
          { code: "free_period", detail: "Free again." },
        ],
      },
      { ...pendingProposal, reasons: [] },
      { ...pendingProposal, aiGenerated: false },
      { ...pendingProposal, rank: 0 },
      { ...pendingProposal, rank: 6 },
      { ...pendingProposal, extra: 1 },
    ];
    for (const bad of badCases) {
      expect(CoverProposalSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("enforces decision, chosenStaffProfileId, decider and decidedAt rules", () => {
    const decided = {
      ...pendingProposal,
      decision: "accepted" as const,
      decidedByStaffProfileId: "rp_coord_01",
      decidedAt: "2026-09-15T14:10:00Z",
    };
    const badCases = [
      { ...decided, decidedByStaffProfileId: null },
      { ...decided, decidedAt: null },
      { ...decided, chosenStaffProfileId: "rp_staff_03" },
      { ...decided, decision: "overridden", chosenStaffProfileId: null },
      { ...decided, decision: "pending" },
      { ...decided, decidedAt: "2026-09-15T14:04:59Z" },
    ];
    for (const bad of badCases) {
      expect(CoverProposalSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("CoverAssignmentSchema", () => {
  it("accepts proposal-backed and manual assignments across statuses", () => {
    for (const status of ["assigned", "done", "cancelled", "missed"] as const) {
      expect(CoverAssignmentSchema.safeParse({ ...proposalAssignment, status }).success).toBe(true);
      expect(
        CoverAssignmentSchema.safeParse({
          ...proposalAssignment,
          source: "manual",
          coverProposalId: null,
          notifiedAt: null,
          status,
        }).success,
      ).toBe(true);
    }
  });

  it("rejects mismatched coverProposalId, extra keys and timestamp order", () => {
    const badCases = [
      { ...proposalAssignment, source: "manual", coverProposalId: "cprop_01" },
      { ...proposalAssignment, source: "proposal", coverProposalId: null },
      { ...proposalAssignment, extra: "x" },
      { ...proposalAssignment, updatedAt: "2026-09-15T14:11:59Z" },
    ];
    for (const bad of badCases) {
      expect(CoverAssignmentSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("CoverFairnessRuleSchema and CoverLoadSchema", () => {
  it("accepts valid fairness rules and cover loads", () => {
    expect(CoverFairnessRuleSchema.safeParse(fairnessRule).success).toBe(true);
    expect(
      CoverFairnessRuleSchema.safeParse({
        ...fairnessRule,
        maxCoversPerWeek: 0,
        maxCoversPerDay: 0,
        protectedFreePeriodsPerDay: 4,
        excludeStaffProfileIds: [],
        active: false,
      }).success,
    ).toBe(true);
    expect(CoverLoadSchema.safeParse(coverLoad).success).toBe(true);
    expect(CoverLoadSchema.safeParse({ ...coverLoad, covers: 0, minutes: 0 }).success).toBe(true);
  });

  it("rejects invalid limits, duplicates, extra keys and bad timestamps", () => {
    const badRules = [
      { ...fairnessRule, maxCoversPerWeek: 2, maxCoversPerDay: 3 },
      { ...fairnessRule, maxCoversPerWeek: 21 },
      { ...fairnessRule, maxCoversPerDay: 7 },
      { ...fairnessRule, protectedFreePeriodsPerDay: 5 },
      { ...fairnessRule, excludeStaffProfileIds: ["rp_head_01", "rp_head_01"] },
      { ...fairnessRule, extra: true },
      { ...fairnessRule, updatedAt: "2026-07-19T00:00:00Z" },
    ];
    for (const bad of badRules) {
      expect(CoverFairnessRuleSchema.safeParse(bad).success).toBe(false);
    }
    expect(CoverLoadSchema.safeParse({ ...coverLoad, covers: -1 }).success).toBe(false);
    expect(CoverLoadSchema.safeParse({ ...coverLoad, minutes: -5 }).success).toBe(false);
    expect(CoverLoadSchema.safeParse({ ...coverLoad, extra: true }).success).toBe(false);
  });
});

describe("CoverOverrideInputSchema and CoverManualAssignInputSchema", () => {
  it("accepts valid write inputs and rejects missing, empty or extra keys", () => {
    const override: CoverOverrideInput = { chosenStaffProfileId: "rp_staff_03" };
    const manual: CoverManualAssignInput = {
      coverRequestId: "creq_01",
      timetableSlotId: "slot_01",
      coverStaffProfileId: "rp_staff_02",
    };
    expect(CoverOverrideInputSchema.safeParse(override).success).toBe(true);
    expect(CoverManualAssignInputSchema.safeParse(manual).success).toBe(true);

    for (const bad of [{}, { chosenStaffProfileId: "" }, { ...override, extra: true }]) {
      expect(CoverOverrideInputSchema.safeParse(bad).success).toBe(false);
    }
    for (const bad of [
      {},
      { ...manual, coverRequestId: "" },
      { ...manual, timetableSlotId: "" },
      { ...manual, coverStaffProfileId: "" },
      { ...manual, extra: 1 },
    ]) {
      expect(CoverManualAssignInputSchema.safeParse(bad).success).toBe(false);
    }
  });
});
