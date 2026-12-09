import { describe, expect, it } from "vitest";
import {
  ResearchEthicsApprovalSchema,
  ResearchEthicsDecisionInputSchema,
  ResearchPublicationAuthorSchema,
  ResearchPublicationSchema,
  type ResearchEthicsApproval,
  type ResearchPublication,
  type ResearchPublicationAuthor,
} from "./index";

const createdAt = "2026-02-01T09:00:00Z";
const submittedAt = "2026-02-01T09:00:00.0001Z";
const decidedAt = "2026-02-01T09:00:00.0002Z";
const staffAuthor = { order: 1, staffProfileId: "staff-1", learnerId: null, externalName: null };
const learnerAuthor = {
  order: 2,
  staffProfileId: null,
  learnerId: "learner-1",
  externalName: null,
};
const externalAuthor = {
  order: 3,
  staffProfileId: null,
  learnerId: null,
  externalName: "Asha Rao",
};
const publication: ResearchPublication = {
  id: "publication-1",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  projectId: "project-1",
  kind: "journal_article",
  title: "Learning in shared spaces",
  venue: "Journal of Learning Spaces",
  status: "draft",
  doi: "10.1234/learning.spaces",
  publishedOn: null,
  authors: [staffAuthor, learnerAuthor, externalAuthor],
  fileId: "file-1",
  openAccess: true,
  createdAt,
  updatedAt: "2026-02-01T09:00:00.000Z",
};

const draft: ResearchEthicsApproval = {
  id: "ethics-1",
  tenantId: "tenant-1",
  projectId: "project-1",
  committeeName: "Research Ethics Committee",
  reference: "REC-2026-001",
  riskLevel: "low",
  involvesHumanParticipants: true,
  involvesMinors: true,
  status: "draft",
  submittedAt: null,
  decidedByStaffProfileId: null,
  decidedAt: null,
  conditions: null,
  validFrom: null,
  validUntil: null,
  decisionFileId: null,
  createdAt,
  updatedAt: createdAt,
};
const submitted: ResearchEthicsApproval = { ...draft, status: "submitted", submittedAt };
const rejected: ResearchEthicsApproval = {
  ...submitted,
  status: "rejected",
  decidedByStaffProfileId: "staff-2",
  decidedAt,
  decisionFileId: "file-2",
  updatedAt: decidedAt,
};
const approved: ResearchEthicsApproval = {
  ...rejected,
  status: "approved",
  validFrom: "2026-02-01",
  validUntil: "2027-02-01",
};
const conditional: ResearchEthicsApproval = {
  ...approved,
  status: "approved_with_conditions",
  conditions: "Report progress quarterly",
};

describe("ResearchPublicationAuthorSchema", () => {
  const invalidAuthors: [string, Partial<ResearchPublicationAuthor>][] = [
    ["no identity", { staffProfileId: null }],
    ["both staff and learner ids", { learnerId: "learner-1" }],
    ["an id and external name", { externalName: "Asha Rao" }],
    ["a fractional order", { order: 1.5 }],
    ["an order below one", { order: 0 }],
    ["an order above 50", { order: 51 }],
  ];

  it.each(invalidAuthors)("rejects %s", (_label, patch) => {
    const result = ResearchPublicationAuthorSchema.safeParse({ ...staffAuthor, ...patch });
    expect(result.success).toBe(false);
  });

  it("rejects extra author fields", () => {
    const result = ResearchPublicationAuthorSchema.safeParse({ ...staffAuthor, extra: true });
    expect(result.success).toBe(false);
  });
});

describe("ResearchPublicationSchema", () => {
  it.each(["draft", "submitted", "accepted", "published", "rejected"] as const)(
    "accepts %s with staff, learner and external authors",
    (status) => {
      const publishedOn = status === "published" ? "2026-02-02" : null;
      const row = { ...publication, status, publishedOn };
      expect(ResearchPublicationSchema.parse(row)).toEqual(row);
    },
  );

  const invalidPublications: [string, Partial<ResearchPublication>][] = [
    ["no authors", { authors: [] }],
    ["orders 1 and 3", { authors: [staffAuthor, externalAuthor] }],
    ["duplicate orders", { authors: [staffAuthor, { ...learnerAuthor, order: 1 }] }],
    ["duplicate staff ids", { authors: [staffAuthor, { ...staffAuthor, order: 2 }] }],
    ["duplicate learner ids", { authors: [{ ...learnerAuthor, order: 1 }, learnerAuthor] }],
    [
      "51 authors",
      {
        authors: Array.from({ length: 51 }, (_, index) => ({
          ...externalAuthor,
          order: index + 1,
        })),
      },
    ],
    ["a bad DOI", { doi: "10.1234/with spaces" }],
    ["published without a date", { status: "published" }],
    ["draft with a publication date", { publishedOn: "2026-02-02" }],
    ["an update before creation", { updatedAt: "2026-02-01T08:59:59.9999Z" }],
  ];

  it.each(invalidPublications)("rejects %s", (_label, patch) => {
    expect(ResearchPublicationSchema.safeParse({ ...publication, ...patch }).success).toBe(false);
  });

  it("rejects extra publication fields", () => {
    const result = ResearchPublicationSchema.safeParse({ ...publication, extra: true });
    expect(result.success).toBe(false);
  });
});

describe("ResearchEthicsApprovalSchema", () => {
  const validApprovals: ResearchEthicsApproval[] = [
    draft,
    submitted,
    approved,
    conditional,
    rejected,
    { ...approved, status: "expired" },
    { ...submitted, status: "withdrawn" },
  ];

  it.each(validApprovals)("accepts $status", (row) => {
    expect(ResearchEthicsApprovalSchema.parse(row)).toEqual(row);
  });

  const invalidApprovals: [string, ResearchEthicsApproval][] = [
    ["minors without human participants", { ...draft, involvesHumanParticipants: false }],
    ["draft with a submission time", { ...draft, submittedAt }],
    ["withdrawn without a submission time", { ...draft, status: "withdrawn" }],
    ["approved without a decider", { ...approved, decidedByStaffProfileId: null }],
    ["approved without a decision time", { ...approved, decidedAt: null }],
    ["approved without validity dates", { ...approved, validFrom: null, validUntil: null }],
    ["approved with one validity date", { ...approved, validUntil: null }],
    ["rejected with validity dates", { ...approved, status: "rejected" }],
    ["submitted with a decision", { ...rejected, status: "submitted" }],
    ["conditional approval without conditions", { ...conditional, conditions: null }],
    ["unconditional approval with conditions", { ...conditional, status: "approved" }],
    ["equal validity dates", { ...approved, validUntil: approved.validFrom }],
    ["decision before submission", { ...approved, submittedAt: decidedAt, decidedAt: submittedAt }],
    ["a submission before creation", { ...submitted, createdAt: decidedAt, updatedAt: decidedAt }],
    ["an update before creation", { ...approved, createdAt: submittedAt, updatedAt: createdAt }],
  ];

  it.each(invalidApprovals)("rejects %s", (_label, row) => {
    expect(ResearchEthicsApprovalSchema.safeParse(row).success).toBe(false);
  });

  it("rejects participant names and consent fields", () => {
    for (const extra of [{ participantName: "Asha Rao" }, { consent: true }]) {
      expect(ResearchEthicsApprovalSchema.safeParse({ ...draft, ...extra }).success).toBe(false);
    }
  });
});

describe("ResearchEthicsDecisionInputSchema", () => {
  const validDecisions = [
    { decision: "approved", conditions: null, validFrom: "2026-12-01", validUntil: "2027-12-01" },
    {
      decision: "approved_with_conditions",
      conditions: "Submit quarterly protocol reports.",
      validFrom: "2026-12-01",
      validUntil: "2027-12-01",
    },
    { decision: "rejected", conditions: null, validFrom: null, validUntil: null },
  ] as const;

  it.each(validDecisions)("accepts $decision", (value) => {
    expect(ResearchEthicsDecisionInputSchema.parse(value)).toEqual(value);
  });

  it.each([
    [
      "approved_with_conditions without conditions",
      {
        decision: "approved_with_conditions",
        conditions: null,
        validFrom: "2026-12-01",
        validUntil: "2027-12-01",
      },
      "conditions",
    ],
    [
      "approved with conditions",
      {
        decision: "approved",
        conditions: "Extra",
        validFrom: "2026-12-01",
        validUntil: "2027-12-01",
      },
      "conditions",
    ],
    [
      "approved without validity",
      { decision: "approved", conditions: null, validFrom: null, validUntil: null },
      "validFrom",
    ],
    [
      "rejected with validity",
      {
        decision: "rejected",
        conditions: null,
        validFrom: "2026-12-01",
        validUntil: "2027-12-01",
      },
      "validFrom",
    ],
    [
      "validUntil equal to validFrom",
      {
        decision: "approved",
        conditions: null,
        validFrom: "2026-12-01",
        validUntil: "2026-12-01",
      },
      "validUntil",
    ],
    [
      "extra fields",
      { decision: "rejected", conditions: null, validFrom: null, validUntil: null, extra: true },
      undefined,
    ],
  ])("rejects %s", (_label, value, path) => {
    const res = ResearchEthicsDecisionInputSchema.safeParse(value);
    expect(res.success).toBe(false);
    if (!res.success && path) expect(res.error.issues[0]?.path[0]).toBe(path);
  });
});
