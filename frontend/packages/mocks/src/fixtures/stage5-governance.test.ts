import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import * as G from "./governance";
import * as G2 from "./governance-2";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { LEARNERS } from "./learner-records";
import { PEOPLE } from "./people";
import * as P from "./policies";
import { ROLE_PROFILES } from "./role-profiles";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly TenantRow[]][] = [
  ["bodies", C.GovernanceBodySchema, G.GOVERNANCE_BODIES],
  ["meetings", C.GovernanceMeetingSchema, G.GOVERNANCE_MEETINGS],
  ["resolutions", C.GovernanceResolutionSchema, G2.GOVERNANCE_RESOLUTIONS],
  ["minutes", C.GovernanceMinutesSchema, G2.GOVERNANCE_MINUTES],
  ["AI minutes summaries", C.GovernanceMinutesAiSummarySchema, G2.GOVERNANCE_MINUTES_AI_SUMMARIES],
  ["policies", C.PolicySchema, P.POLICIES],
  ["policy versions", C.PolicyVersionSchema, P.POLICY_VERSIONS],
  ["policy acknowledgements", C.PolicyAcknowledgementSchema, P.POLICY_ACKNOWLEDGEMENTS],
];

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  if (profile.campusId) {
    expect(ref(CAMPUSES, profile.campusId, tenantId).institutionId).toBe(profile.institutionId);
  }
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T>(values: readonly T[], expected: readonly T[]) {
  expect(new Set(values)).toEqual(new Set(expected));
}

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

function contiguousVersions(groups: Map<string, number[]>) {
  for (const [parentId, numbers] of groups) {
    const sorted = [...numbers].sort((a, b) => a - b);
    expect(sorted, parentId).toEqual(sorted.map((_, index) => index + 1));
  }
}

it.each(sets)("%s parse, have unique IDs and contain no URLs or emails", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  for (const row of rows) {
    expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    expect(schema.safeParse(row).error, row.id ?? name).toBeUndefined();
    expect(JSON.stringify(row), row.id ?? name).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.|@)/i);
  }
});

it("covers every demo tenant and all M90 governance and policy variants", () => {
  for (const [, , rows] of sets) {
    covers(
      rows.map((row) => row.tenantId),
      Object.values(TENANT),
    );
  }
  covers(
    G.GOVERNANCE_BODIES.map((row) => row.kind),
    C.GovernanceBodyKindSchema.options,
  );
  covers(
    G.GOVERNANCE_BODIES.flatMap((row) => row.members.map((member) => member.role)),
    C.GovernanceMemberRoleSchema.options,
  );
  covers(
    G.GOVERNANCE_MEETINGS.map((row) => row.status),
    C.GovernanceMeetingStatusSchema.options,
  );
  covers(
    G2.GOVERNANCE_RESOLUTIONS.map((row) => row.outcome),
    C.GovernanceResolutionOutcomeSchema.options,
  );
  covers(
    G2.GOVERNANCE_MINUTES.map((row) => row.status),
    C.GovernanceMinutesStatusSchema.options,
  );
  covers(
    G2.GOVERNANCE_MINUTES_AI_SUMMARIES.map((row) => row.decision),
    C.GovernanceMinutesAiSummaryDecisionSchema.options,
  );
  covers(
    P.POLICIES.map((row) => row.category),
    C.PolicyCategorySchema.options,
  );
  covers(
    P.POLICY_VERSIONS.map((row) => row.status),
    C.PolicyVersionStatusSchema.options,
  );
  covers(
    P.POLICY_VERSIONS.flatMap((row) => row.audiences),
    C.PolicyAudienceSchema.options,
  );
  covers(
    P.POLICY_ACKNOWLEDGEMENTS.map((row) => row.subject.kind),
    C.PolicyAcknowledgementSubjectKindSchema.options,
  );
});

it("links governance bodies, meetings, resolutions, minutes and AI summaries within each tenant", () => {
  for (const body of G.GOVERNANCE_BODIES) {
    if (body.institutionId) ref(INSTITUTIONS, body.institutionId, body.tenantId);
    if (body.parentBodyId) {
      expect(body.parentBodyId).not.toBe(body.id);
      ref(G.GOVERNANCE_BODIES, body.parentBodyId, body.tenantId);
    }
    for (const member of body.members) staffRef(member.staffProfileId, body.tenantId);
  }

  for (const meeting of G.GOVERNANCE_MEETINGS) {
    const body = ref(G.GOVERNANCE_BODIES, meeting.bodyId, meeting.tenantId);
    const memberIds = new Set(body.members.map((member) => member.staffProfileId));
    datesInYear(meeting.tenantId, meeting.startsAt, meeting.endsAt);
    for (const item of meeting.agenda) {
      staffRef(item.presenterStaffProfileId, meeting.tenantId);
      if (item.presenterStaffProfileId)
        expect(memberIds.has(item.presenterStaffProfileId)).toBe(true);
    }
  }

  unique(G2.GOVERNANCE_RESOLUTIONS.map((row) => `${row.tenantId}:${row.number}`));
  for (const resolution of G2.GOVERNANCE_RESOLUTIONS) {
    const meeting = ref(G.GOVERNANCE_MEETINGS, resolution.meetingId, resolution.tenantId);
    expect(meeting.status).toBe("held");
    expect(meeting.agenda.some((item) => item.order === resolution.agendaOrder)).toBe(true);
    staffRef(resolution.recordedByStaffProfileId, resolution.tenantId);
  }

  const minuteVersions = new Map<string, number[]>();
  for (const minutes of G2.GOVERNANCE_MINUTES) {
    const meeting = ref(G.GOVERNANCE_MEETINGS, minutes.meetingId, minutes.tenantId);
    expect(meeting.status).toBe("held");
    staffRef(minutes.approvedByStaffProfileId, minutes.tenantId);
    datesInYear(minutes.tenantId, minutes.approvedAt);
    minuteVersions.set(minutes.meetingId, [
      ...(minuteVersions.get(minutes.meetingId) ?? []),
      minutes.version,
    ]);
  }
  contiguousVersions(minuteVersions);

  const personalNames = PEOPLE.flatMap((person) => [
    person.legalName,
    ...(person.preferredName ? [person.preferredName] : []),
  ]);
  for (const summary of G2.GOVERNANCE_MINUTES_AI_SUMMARIES) {
    expect(summary.aiGenerated).toBe(true);
    const minutes = ref(G2.GOVERNANCE_MINUTES, summary.minutesId, summary.tenantId);
    const meeting = ref(G.GOVERNANCE_MEETINGS, minutes.meetingId, summary.tenantId);
    const body = ref(G.GOVERNANCE_BODIES, meeting.bodyId, summary.tenantId);
    const memberIds = new Set(body.members.map((member) => member.staffProfileId));
    staffRef(summary.decidedByStaffProfileId, summary.tenantId);
    datesInYear(summary.tenantId, summary.createdAt, summary.decidedAt);
    const texts = [summary.summary, ...summary.actionItems.map((item) => item.text)].join(" ");
    for (const name of personalNames) expect(texts).not.toContain(name);
    for (const item of summary.actionItems) {
      staffRef(item.ownerStaffProfileId, summary.tenantId);
      if (item.ownerStaffProfileId) expect(memberIds.has(item.ownerStaffProfileId)).toBe(true);
      datesInYear(summary.tenantId, item.dueOn);
    }
  }
});

it("links policies, contiguous versions and approved-only acknowledgements within each tenant", () => {
  unique(P.POLICIES.map((row) => `${row.tenantId}:${row.code}`));
  for (const policy of P.POLICIES) {
    if (policy.institutionId) ref(INSTITUTIONS, policy.institutionId, policy.tenantId);
    staffRef(policy.ownerStaffProfileId, policy.tenantId);
  }

  const versionNumbers = new Map<string, number[]>();
  const approvedCount = new Map<string, number>();
  for (const version of P.POLICY_VERSIONS) {
    ref(P.POLICIES, version.policyId, version.tenantId);
    staffRef(version.approvedByStaffProfileId, version.tenantId);
    if (version.approvingBodyId)
      ref(G.GOVERNANCE_BODIES, version.approvingBodyId, version.tenantId);
    datesInYear(version.tenantId, version.approvedAt, version.effectiveFrom, version.nextReviewOn);
    versionNumbers.set(version.policyId, [
      ...(versionNumbers.get(version.policyId) ?? []),
      version.version,
    ]);
    if (version.status === "approved") {
      approvedCount.set(version.policyId, (approvedCount.get(version.policyId) ?? 0) + 1);
    }
  }
  contiguousVersions(versionNumbers);
  for (const count of approvedCount.values()) expect(count).toBeLessThanOrEqual(1);

  unique(P.POLICY_ACKNOWLEDGEMENTS.map((row) => row.clientId));
  unique(
    P.POLICY_ACKNOWLEDGEMENTS.map(
      (row) => `${row.policyVersionId}:${row.subject.kind}:${row.subject.id}`,
    ),
  );
  for (const ack of P.POLICY_ACKNOWLEDGEMENTS) {
    const version = ref(P.POLICY_VERSIONS, ack.policyVersionId, ack.tenantId);
    expect(version.status).toBe("approved");
    expect(version.acknowledgementRequired).toBe(true);
    datesInYear(ack.tenantId, ack.acknowledgedAt, ack.createdAt);
    if (ack.subject.kind === "staff") {
      staffRef(ack.subject.id, ack.tenantId);
      expect(
        version.audiences.some(
          (a) => a === "all_staff" || a === "teaching_staff" || a === "governors",
        ),
      ).toBe(true);
    } else if (ack.subject.kind === "learner") {
      ref(LEARNERS, ack.subject.id, ack.tenantId);
      expect(version.audiences).toContain("learners");
    } else {
      const profile = ref(ROLE_PROFILES, ack.subject.id, ack.tenantId);
      expect(profile.kind).toBe("guardian");
      ref(PEOPLE, profile.personId, ack.tenantId);
      expect(version.audiences).toContain("guardians");
    }
  }
});
