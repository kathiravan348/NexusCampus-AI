import { describe, expect, it } from "vitest";
import type { z } from "zod";
import {
  GovernanceAiSummaryDecisionInputSchema,
  GovernanceBodySchema,
  GovernanceMeetingCancelInputSchema,
  GovernanceMeetingInputSchema,
  GovernanceMeetingSchema,
  GovernanceMinutesAiSummarySchema,
  GovernanceMinutesSchema,
  GovernanceResolutionInputSchema,
  GovernanceResolutionSchema,
} from "./governance";

const T0 = "2026-09-15T09:00:00Z";
const T1 = "2026-09-15T10:30:00Z";

const expectOk = (schema: z.ZodType, values: readonly unknown[]) => {
  for (const value of values) expect(schema.safeParse(value).success).toBe(true);
};
const expectFail = (schema: z.ZodType, values: readonly unknown[]) => {
  for (const value of values) expect(schema.safeParse(value).success).toBe(false);
};

const baseBody = {
  id: "gov-body-1",
  tenantId: "ten-1",
  institutionId: null,
  name: "Board of Governors",
  kind: "governing_board" as const,
  parentBodyId: null,
  members: [
    { staffProfileId: "staff-1", role: "chair" as const },
    { staffProfileId: "staff-2", role: "secretary" as const },
    { staffProfileId: "staff-3", role: "member" as const },
    { staffProfileId: "staff-4", role: "observer" as const },
  ],
  quorum: 3,
  createdAt: T0,
  updatedAt: T1,
};

const baseMeeting = {
  id: "gov-mtg-1",
  tenantId: "ten-1",
  bodyId: "gov-body-1",
  title: "Autumn Term Board Meeting",
  startsAt: "2026-09-20T09:00:00Z",
  endsAt: "2026-09-20T11:30:00Z",
  location: "Council Room",
  status: "scheduled" as const,
  agenda: [
    {
      order: 1,
      title: "Approval of previous minutes",
      presenterStaffProfileId: "staff-1",
      paperFileIds: ["file-1", "file-2"],
    },
    { order: 2, title: "Annual budget review", presenterStaffProfileId: null, paperFileIds: [] },
  ],
  packFileId: "file-pack-1",
  cancelReason: null,
  createdAt: T0,
  updatedAt: T1,
};

const baseResolution = {
  id: "gov-res-1",
  tenantId: "ten-1",
  meetingId: "gov-mtg-1",
  agendaOrder: 2,
  number: "GB-2026/01",
  text: "Approve the 2026-27 capital budget.",
  votesFor: 6,
  votesAgainst: 1,
  abstentions: 1,
  outcome: "passed" as const,
  recordedByStaffProfileId: "staff-2",
  createdAt: T0,
  updatedAt: T1,
};

const baseMinutes = {
  id: "gov-min-1",
  tenantId: "ten-1",
  meetingId: "gov-mtg-1",
  version: 1,
  fileId: "file-min-1",
  status: "draft" as const,
  approvedByStaffProfileId: null,
  approvedAt: null,
  createdAt: T0,
  updatedAt: T1,
};

const baseSummary = {
  id: "gov-sum-1",
  tenantId: "ten-1",
  minutesId: "gov-min-1",
  aiGenerated: true as const,
  summary: "The board approved the capital budget and requested a Q2 update.",
  actionItems: [
    { text: "Circulate Q2 variance report", ownerStaffProfileId: "staff-2", dueOn: "2026-10-15" },
    { text: "Publish updated terms of reference", ownerStaffProfileId: null, dueOn: null },
  ],
  createdAt: T0,
  decision: "pending" as const,
  decidedByStaffProfileId: null,
  decidedAt: null,
};

describe("GovernanceBodySchema", () => {
  it("accepts a body of each kind", () => {
    expectOk(GovernanceBodySchema, [
      baseBody,
      { ...baseBody, institutionId: "inst-1", kind: "academic_senate" },
      { ...baseBody, kind: "committee" },
      { ...baseBody, kind: "sub_committee", parentBodyId: "gov-body-1" },
    ]);
  });

  it("rejects invalid parent, chairs, duplicates, quorum, extra keys and inverted times", () => {
    expectFail(GovernanceBodySchema, [
      { ...baseBody, extra: true },
      { ...baseBody, members: [{ ...baseBody.members[0], extra: 1 }], quorum: 1 },
      { ...baseBody, kind: "sub_committee" },
      { ...baseBody, parentBodyId: "gov-body-0" },
      { ...baseBody, members: [{ staffProfileId: "staff-2", role: "member" }], quorum: 1 },
      {
        ...baseBody,
        members: [
          { staffProfileId: "staff-1", role: "chair" },
          { staffProfileId: "staff-2", role: "chair" },
        ],
        quorum: 2,
      },
      {
        ...baseBody,
        members: [
          { staffProfileId: "staff-1", role: "chair" },
          { staffProfileId: "staff-1", role: "member" },
        ],
        quorum: 1,
      },
      { ...baseBody, quorum: 4 },
      { ...baseBody, quorum: 0 },
      {
        ...baseBody,
        createdAt: "2026-09-15T09:00:00.100Z",
        updatedAt: "2026-09-15T09:00:00.099Z",
      },
    ]);
  });
});

describe("GovernanceMeetingSchema", () => {
  it("accepts scheduled, held and cancelled meetings up to 12 h long", () => {
    expectOk(GovernanceMeetingSchema, [
      baseMeeting,
      {
        ...baseMeeting,
        endsAt: "2026-09-20T21:00:00Z",
        location: null,
        packFileId: null,
        status: "held",
      },
      { ...baseMeeting, status: "cancelled", cancelReason: "Quorum unavailable" },
    ]);
  });

  it("rejects bad windows, agenda order, >10 papers, cancelReason mismatch and extra keys", () => {
    const [first, second] = baseMeeting.agenda;
    expectFail(GovernanceMeetingSchema, [
      { ...baseMeeting, extra: 1 },
      { ...baseMeeting, agenda: [{ ...first, extra: 1 }] },
      { ...baseMeeting, endsAt: baseMeeting.startsAt },
      { ...baseMeeting, endsAt: "2026-09-20T08:59:59Z" },
      { ...baseMeeting, endsAt: "2026-09-20T21:00:00.001Z" },
      {
        ...baseMeeting,
        agenda: [
          { ...first, order: 2 },
          { ...second, order: 1 },
        ],
      },
      { ...baseMeeting, agenda: [{ ...first, order: 2 }] },
      { ...baseMeeting, agenda: [] },
      {
        ...baseMeeting,
        agenda: [{ ...first, paperFileIds: Array.from({ length: 11 }, (_, i) => `file-${i}`) }],
      },
      { ...baseMeeting, agenda: [{ ...first, paperFileIds: ["file-1", "file-1"] }] },
      { ...baseMeeting, status: "cancelled" },
      { ...baseMeeting, cancelReason: "Moved" },
      { ...baseMeeting, updatedAt: "2026-09-15T08:59:59Z" },
    ]);
  });
});

describe("GovernanceResolutionSchema", () => {
  it("accepts passed, rejected (incl. tie) and deferred resolutions", () => {
    expectOk(GovernanceResolutionSchema, [
      baseResolution,
      { ...baseResolution, votesFor: 3, votesAgainst: 3, outcome: "rejected" },
      { ...baseResolution, votesFor: 0, votesAgainst: 0, abstentions: 0, outcome: "deferred" },
    ]);
  });

  it("rejects bad numbers, outcome/tally mismatches, extra keys and inverted times", () => {
    expectFail(GovernanceResolutionSchema, [
      { ...baseResolution, extra: 1 },
      ...["res-01", "-GB-01", "R", "GB 01", `A${"1".repeat(31)}`].map((number) => ({
        ...baseResolution,
        number,
      })),
      { ...baseResolution, votesFor: 2, votesAgainst: 4, outcome: "passed" },
      { ...baseResolution, votesFor: 3, votesAgainst: 3, outcome: "passed" },
      { ...baseResolution, votesFor: 5, votesAgainst: 2, outcome: "rejected" },
      { ...baseResolution, updatedAt: "2026-09-15T08:00:00Z" },
    ]);
  });
});

describe("GovernanceMinutesSchema", () => {
  it("accepts draft and approved minutes", () => {
    expectOk(GovernanceMinutesSchema, [
      baseMinutes,
      {
        ...baseMinutes,
        version: 2,
        status: "approved",
        approvedByStaffProfileId: "staff-1",
        approvedAt: T1,
      },
    ]);
  });

  it("rejects bad approval fields, early approval, extra keys and inverted times", () => {
    expectFail(GovernanceMinutesSchema, [
      { ...baseMinutes, extra: 1 },
      { ...baseMinutes, status: "approved", approvedAt: T1 },
      { ...baseMinutes, status: "approved", approvedByStaffProfileId: "staff-1" },
      { ...baseMinutes, approvedByStaffProfileId: "staff-1", approvedAt: T1 },
      {
        ...baseMinutes,
        status: "approved",
        approvedByStaffProfileId: "staff-1",
        approvedAt: "2026-09-15T08:59:59Z",
      },
      { ...baseMinutes, updatedAt: "2026-09-15T08:00:00Z" },
    ]);
  });
});

describe("GovernanceMinutesAiSummarySchema", () => {
  it("accepts pending and decided summaries", () => {
    expectOk(GovernanceMinutesAiSummarySchema, [
      baseSummary,
      { ...baseSummary, actionItems: [] },
      ...(["accepted", "edited", "rejected"] as const).map((decision) => ({
        ...baseSummary,
        decision,
        decidedByStaffProfileId: "staff-1",
        decidedAt: T1,
      })),
    ]);
  });

  it("rejects aiGenerated false, >20 action items, bad decision fields and extra keys", () => {
    expectFail(GovernanceMinutesAiSummarySchema, [
      { ...baseSummary, extra: 1 },
      { ...baseSummary, actionItems: [{ ...baseSummary.actionItems[0], extra: 1 }] },
      { ...baseSummary, aiGenerated: false },
      {
        ...baseSummary,
        actionItems: Array.from({ length: 21 }, (_, i) => ({
          text: `Action ${i + 1}`,
          ownerStaffProfileId: null,
          dueOn: null,
        })),
      },
      { ...baseSummary, decision: "accepted", decidedByStaffProfileId: "staff-1" },
      { ...baseSummary, decision: "rejected", decidedAt: T1 },
      { ...baseSummary, decidedByStaffProfileId: "staff-1", decidedAt: T1 },
      {
        ...baseSummary,
        decision: "edited",
        decidedByStaffProfileId: "staff-1",
        decidedAt: "2026-09-15T08:59:59Z",
      },
    ]);
  });
});

describe("M90 governance write input schemas", () => {
  const clientId = "550e8400-e29b-41d4-a716-446655440000";
  const meetingInput = {
    clientId,
    bodyId: baseMeeting.bodyId,
    title: baseMeeting.title,
    startsAt: baseMeeting.startsAt,
    endsAt: baseMeeting.endsAt,
    location: baseMeeting.location,
    agenda: baseMeeting.agenda,
  };
  const resolutionInput = {
    clientId,
    meetingId: baseResolution.meetingId,
    agendaOrder: baseResolution.agendaOrder,
    number: baseResolution.number,
    text: baseResolution.text,
    votesFor: baseResolution.votesFor,
    votesAgainst: baseResolution.votesAgainst,
    abstentions: baseResolution.abstentions,
    outcome: baseResolution.outcome,
  };

  it("validates GovernanceMeetingInputSchema and GovernanceMeetingCancelInputSchema", () => {
    expectOk(GovernanceMeetingInputSchema, [
      meetingInput,
      { ...meetingInput, location: null, endsAt: "2026-09-20T21:00:00Z" },
    ]);
    expectFail(GovernanceMeetingInputSchema, [
      { ...meetingInput, extra: 1 },
      { ...meetingInput, clientId: "not-a-uuid" },
      { ...meetingInput, endsAt: meetingInput.startsAt },
      { ...meetingInput, endsAt: "2026-09-20T21:00:00.001Z" },
      { ...meetingInput, agenda: [] },
      { ...meetingInput, agenda: [{ ...baseMeeting.agenda[0], order: 2 }] },
    ]);
    expectOk(GovernanceMeetingCancelInputSchema, [{ cancelReason: "Quorum unavailable" }]);
    expectFail(GovernanceMeetingCancelInputSchema, [
      { cancelReason: "   " },
      { cancelReason: "a".repeat(301) },
      { cancelReason: "Moved", extra: 1 },
    ]);
  });

  it("validates GovernanceResolutionInputSchema and GovernanceAiSummaryDecisionInputSchema", () => {
    expectOk(GovernanceResolutionInputSchema, [
      resolutionInput,
      { ...resolutionInput, votesFor: 2, votesAgainst: 2, outcome: "rejected" },
      { ...resolutionInput, votesFor: 0, votesAgainst: 0, abstentions: 0, outcome: "deferred" },
    ]);
    expectFail(GovernanceResolutionInputSchema, [
      { ...resolutionInput, extra: 1 },
      { ...resolutionInput, clientId: "bad" },
      { ...resolutionInput, number: "bad-num" },
      { ...resolutionInput, votesFor: 1, votesAgainst: 1, outcome: "passed" },
      { ...resolutionInput, votesFor: 3, votesAgainst: 1, outcome: "rejected" },
    ]);

    expectOk(GovernanceAiSummaryDecisionInputSchema, [
      { decision: "accepted", editedSummary: null },
      { decision: "rejected", editedSummary: null },
      { decision: "edited", editedSummary: "Revised board minutes summary." },
    ]);
    expectFail(GovernanceAiSummaryDecisionInputSchema, [
      { decision: "pending", editedSummary: null },
      { decision: "edited", editedSummary: null },
      { decision: "edited", editedSummary: "   " },
      { decision: "accepted", editedSummary: "Not allowed when accepted" },
      { decision: "rejected", editedSummary: "Not allowed when rejected" },
      { decision: "accepted", editedSummary: null, extra: 1 },
    ]);
    const missing = GovernanceAiSummaryDecisionInputSchema.safeParse({
      decision: "edited",
      editedSummary: null,
    });
    expect(missing.success).toBe(false);
    if (!missing.success) expect(missing.error.issues[0]?.path).toEqual(["editedSummary"]);
  });
});
