import { describe, expect, it } from "vitest";
import {
  ServiceAiDecisionInputSchema,
  ServiceAssignInputSchema,
  ServiceCatalogueItemSchema,
  ServiceCommentInputSchema,
  ServiceDeskAiSuggestionSchema,
  ServiceRequestEventSchema,
  ServiceRequestInputSchema,
  ServiceRequestSchema,
  ServiceStatusInputSchema,
  type ServiceCatalogueItem,
  type ServiceDeskAiSuggestion,
  type ServiceRequest,
  type ServiceRequestEvent,
  type ServiceRequestInput,
} from "./index";

const createdAt = "2026-12-07T09:00:00Z";
const updatedAt = "2026-12-07T10:00:00Z";
const beforeCreation = "2026-12-07T08:59:59Z";
const tenantId = "demo-tenant";

const catalogueItem: ServiceCatalogueItem = {
  id: "catalogue-1",
  tenantId,
  institutionId: null,
  code: "IT-HELP",
  name: "IT help",
  category: "it",
  audience: ["learner", "staff"],
  ownerRoleCode: "it-support",
  slaFirstResponseHours: 4,
  slaResolveHours: 24,
  active: true,
  createdAt,
  updatedAt,
};

const request: ServiceRequest = {
  id: "request-1",
  tenantId,
  reference: "SR-0001",
  kind: "request",
  catalogueItemId: catalogueItem.id,
  raisedByPersonId: "person-1",
  anonymous: false,
  subject: "Classroom display",
  body: "The classroom display needs a new cable.",
  namedPersonIds: [],
  assignedToStaffProfileId: "staff-profile-1",
  priority: "normal",
  status: "open",
  firstRespondedAt: null,
  resolvedAt: null,
  dueBy: "2026-12-08T09:00:00Z",
  slaBreached: false,
  attachmentFileIds: ["file-1"],
  createdAt,
  updatedAt,
};

const complaint: ServiceRequest = {
  ...request,
  kind: "complaint",
  catalogueItemId: null,
  subject: "Library desk hours",
  body: "The desk closed before the posted time.",
};

const grievance: ServiceRequest = {
  ...complaint,
  kind: "grievance",
  subject: "Conduct concern",
  body: "I would like to report an incident during a staff meeting.",
  namedPersonIds: ["person-2"],
};

const comment: ServiceRequestEvent = {
  id: "event-1",
  tenantId,
  serviceRequestId: request.id,
  kind: "comment",
  visibility: "requester",
  text: "A technician will check the display.",
  fromStatus: null,
  toStatus: null,
  actorPersonId: "person-3",
  createdAt: updatedAt,
};

const statusChange: ServiceRequestEvent = {
  ...comment,
  kind: "status_change",
  text: null,
  fromStatus: "open",
  toStatus: "in_progress",
};

const triage: ServiceDeskAiSuggestion = {
  id: "suggestion-1",
  tenantId,
  serviceRequestId: request.id,
  kind: "triage",
  aiGenerated: true,
  suggestedCatalogueItemId: catalogueItem.id,
  suggestedPriority: "normal",
  draftText: null,
  reasons: ["The request concerns classroom hardware."],
  createdAt,
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
};

const answerDraft: ServiceDeskAiSuggestion = {
  ...triage,
  kind: "answer_draft",
  suggestedCatalogueItemId: null,
  suggestedPriority: null,
  draftText: "A technician will bring a spare display cable.",
  decision: "accepted",
  decidedByStaffProfileId: "staff-profile-1",
  decidedAt: updatedAt,
};

describe("ServiceCatalogueItemSchema", () => {
  it("parses a tenant-wide service and permits equal SLA targets", () => {
    expect(ServiceCatalogueItemSchema.parse(catalogueItem)).toEqual(catalogueItem);
    expect(
      ServiceCatalogueItemSchema.safeParse({ ...catalogueItem, slaResolveHours: 4 }).success,
    ).toBe(true);
  });

  it.each([
    ["extra fields", { extra: true }],
    ["duplicate audiences", { audience: ["staff", "staff"] }],
    ["a shorter resolution SLA", { slaResolveHours: 3 }],
    ["an update before creation", { updatedAt: beforeCreation }],
  ])("rejects %s", (_label, change) => {
    expect(ServiceCatalogueItemSchema.safeParse({ ...catalogueItem, ...change }).success).toBe(
      false,
    );
  });
});

describe("ServiceRequestSchema", () => {
  it.each([
    ["an open request", request],
    ["a complaint", complaint],
    ["a named grievance", grievance],
    ["a request with unreadable sealed text", { ...request, subject: null, body: null }],
    ["an anonymous grievance", { ...grievance, anonymous: true, raisedByPersonId: null }],
    ["a resolved request", { ...request, status: "resolved", resolvedAt: updatedAt }],
    ["a closed request", { ...request, status: "closed", resolvedAt: updatedAt }],
    ["a first response at creation", { ...request, firstRespondedAt: "2026-12-07T09:00:00.000Z" }],
  ])("parses %s", (_label, value) => {
    expect(ServiceRequestSchema.parse(value)).toEqual(value);
  });

  it.each([
    ["extra fields", request, { extra: true }],
    ["an anonymous request", request, { anonymous: true, raisedByPersonId: null }],
    ["an anonymous complaint", complaint, { anonymous: true, raisedByPersonId: null }],
    ["an anonymous grievance with a reporter", grievance, { anonymous: true }],
    ["a non-anonymous grievance without a reporter", grievance, { raisedByPersonId: null }],
    ["a request without a catalogue item", request, { catalogueItemId: null }],
    ["a complaint with a catalogue item", complaint, { catalogueItemId: catalogueItem.id }],
    ["a named person as assignee", grievance, { assignedToStaffProfileId: "person-2" }],
    ["a named person on a complaint", complaint, { namedPersonIds: ["person-2"] }],
    ["duplicate named people", grievance, { namedPersonIds: ["person-2", "person-2"] }],
    ["duplicate attachment files", request, { attachmentFileIds: ["file-1", "file-1"] }],
    ["a resolution on an open request", request, { resolvedAt: updatedAt }],
    ["a resolved request without a resolution time", request, { status: "resolved" }],
    ["a resolution before creation", request, { status: "closed", resolvedAt: beforeCreation }],
    ["a response before creation", request, { firstRespondedAt: beforeCreation }],
    ["an update before creation", request, { updatedAt: beforeCreation }],
    [
      "an update before creation at sub-millisecond precision",
      request,
      { createdAt: "2026-12-07T09:00:00.0002Z", updatedAt: "2026-12-07T09:00:00.0001Z" },
    ],
  ])("rejects %s", (_label, value, change) => {
    expect(ServiceRequestSchema.safeParse({ ...value, ...change }).success).toBe(false);
  });
});

describe("ServiceRequestEventSchema", () => {
  it.each([
    ["a comment", comment],
    ["a status change", statusChange],
    ["an assignment", { ...comment, kind: "assignment", visibility: "internal", text: null }],
    ["a system escalation", { ...comment, kind: "escalation", actorPersonId: null }],
  ])("parses %s", (_label, value) => {
    expect(ServiceRequestEventSchema.parse(value)).toEqual(value);
  });

  it.each([
    ["extra fields", comment, { extra: true }],
    ["a status change without toStatus", statusChange, { toStatus: null }],
    ["a status change without fromStatus", statusChange, { fromStatus: null }],
    ["a comment with status transitions", comment, { fromStatus: "open", toStatus: "waiting" }],
  ])("rejects %s", (_label, value, change) => {
    expect(ServiceRequestEventSchema.safeParse({ ...value, ...change }).success).toBe(false);
  });
});

describe("ServiceDeskAiSuggestionSchema", () => {
  it.each([
    ["pending triage", triage],
    [
      "triage without proposed values",
      { ...triage, suggestedCatalogueItemId: null, suggestedPriority: null },
    ],
    ["an accepted answer draft", answerDraft],
    ["an answer draft with unreadable text", { ...answerDraft, draftText: null }],
  ])("parses %s", (_label, value) => {
    expect(ServiceDeskAiSuggestionSchema.parse(value)).toEqual(value);
  });

  it.each([
    ["extra fields", triage, { extra: true }],
    ["missing AI attribution", triage, { aiGenerated: false }],
    ["draft text on triage", triage, { draftText: "Draft answer" }],
    [
      "a catalogue suggestion on an answer draft",
      answerDraft,
      { suggestedCatalogueItemId: catalogueItem.id },
    ],
    ["a priority suggestion on an answer draft", answerDraft, { suggestedPriority: "high" }],
    ["a decision without a person", answerDraft, { decidedByStaffProfileId: null }],
    ["a decision without a timestamp", answerDraft, { decidedAt: null }],
    ["a decision before creation", answerDraft, { decidedAt: beforeCreation }],
    ["a decision maker on pending triage", triage, { decidedByStaffProfileId: "staff-profile-1" }],
    ["a decision timestamp on pending triage", triage, { decidedAt: updatedAt }],
  ])("rejects %s", (_label, value, change) => {
    expect(ServiceDeskAiSuggestionSchema.safeParse({ ...value, ...change }).success).toBe(false);
  });
});

const reqIn: ServiceRequestInput = {
  clientId: "11111111-1111-4111-8111-111111111111",
  kind: "request",
  catalogueItemId: catalogueItem.id,
  anonymous: false,
  subject: "Classroom display",
  body: "The classroom display needs a new cable.",
  namedPersonIds: [],
  attachmentFileIds: ["file-1"],
};

describe("M63 write input schemas", () => {
  it("parses valid write inputs and rejects invalid ones", () => {
    const grv: ServiceRequestInput = {
      ...reqIn,
      kind: "grievance",
      catalogueItemId: null,
      anonymous: true,
      namedPersonIds: ["person-2"],
    };
    const cmp = { ...reqIn, kind: "complaint", catalogueItemId: null };
    expect(ServiceRequestInputSchema.parse(reqIn)).toEqual(reqIn);
    expect(ServiceRequestInputSchema.parse(cmp).kind).toBe("complaint");
    expect(ServiceRequestInputSchema.parse(grv)).toEqual(grv);
    expect(ServiceCommentInputSchema.parse({ text: "Ok", visibility: "requester" }).text).toBe(
      "Ok",
    );
    expect(ServiceAssignInputSchema.parse({ staffProfileId: "sp-1" }).staffProfileId).toBe("sp-1");
    expect(ServiceStatusInputSchema.parse({ toStatus: "closed", note: null }).note).toBeNull();
    expect(ServiceStatusInputSchema.parse({ toStatus: "waiting", note: "Wait" }).note).toBe("Wait");
    expect(
      ServiceAiDecisionInputSchema.parse({ decision: "edited", editedText: "Edit" }).editedText,
    ).toBe("Edit");
    expect(
      ServiceAiDecisionInputSchema.parse({ decision: "accepted", editedText: null }).decision,
    ).toBe("accepted");
    const badReqs = [
      { ...reqIn, extra: true },
      { ...reqIn, subject: null },
      { ...reqIn, body: null },
      { ...reqIn, clientId: "bad" },
      { ...reqIn, catalogueItemId: null },
      { ...reqIn, kind: "complaint" },
      { ...reqIn, anonymous: true },
      { ...cmp, anonymous: true },
      { ...reqIn, namedPersonIds: ["person-2"] },
      { ...grv, namedPersonIds: ["p1", "p1"] },
      { ...grv, namedPersonIds: Array.from({ length: 11 }, (_, i) => `p-${i}`) },
      { ...reqIn, attachmentFileIds: ["f1", "f1"] },
      { ...reqIn, attachmentFileIds: Array.from({ length: 6 }, (_, i) => `f-${i}`) },
    ];
    for (const v of badReqs) expect(ServiceRequestInputSchema.safeParse(v).success).toBe(false);
    for (const r of [
      ServiceCommentInputSchema.safeParse({ text: "   ", visibility: "requester" }),
      ServiceCommentInputSchema.safeParse({ text: "ok", visibility: "requester", extra: 1 }),
      ServiceAssignInputSchema.safeParse({ staffProfileId: "" }),
      ServiceAssignInputSchema.safeParse({ staffProfileId: "sp-1", extra: 1 }),
      ServiceStatusInputSchema.safeParse({ toStatus: "closed", note: "   " }),
      ServiceStatusInputSchema.safeParse({ toStatus: "closed", note: "x".repeat(501) }),
      ServiceAiDecisionInputSchema.safeParse({ decision: "edited", editedText: null }),
      ServiceAiDecisionInputSchema.safeParse({ decision: "accepted", editedText: "no" }),
      ServiceAiDecisionInputSchema.safeParse({ decision: "rejected", editedText: "no" }),
      ServiceAiDecisionInputSchema.safeParse({ decision: "pending", editedText: null }),
    ]) {
      expect(r.success).toBe(false);
    }
  });
});
