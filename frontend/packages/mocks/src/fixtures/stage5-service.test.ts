import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { ACADEMIC_CALENDARS } from "./calendars";
import { STAFF_EMPLOYMENTS } from "./hr";
import { PEOPLE } from "./people";
import { ROLE_PROFILES } from "./role-profiles";
import * as S from "./service-desk";
import * as S2 from "./service-desk-2";
import { DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly TenantRow[]][] = [
  ["service catalogue items", C.ServiceCatalogueItemSchema, S.SERVICE_CATALOGUE_ITEMS],
  ["service requests", C.ServiceRequestSchema, S.SERVICE_REQUESTS],
  ["service request events", C.ServiceRequestEventSchema, S2.SERVICE_REQUEST_EVENTS],
  ["service desk AI suggestions", C.ServiceDeskAiSuggestionSchema, S2.SERVICE_DESK_AI_SUGGESTIONS],
];

const staff = ROLE_PROFILES.filter((row) => row.kind === "staff");
const allTenantIds = DEMO_TENANTS.map((t) => t.tenantId);

function ref<T extends TenantRow>(rows: readonly T[], id: string | null, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function expectInCalendarYear(tenantId: string, value: string | null) {
  if (!value) return;
  const date = value.slice(0, 10);
  const cal = ACADEMIC_CALENDARS.find((c) => c.tenantId === tenantId);
  if (!cal) throw new Error(`Missing calendar for ${tenantId}`);
  expect(date >= cal.startsOn && date <= cal.endsOn, `${tenantId}: ${date}`).toBe(true);
}

function collectStrings(value: unknown, key = ""): [string, string][] {
  if (typeof value === "string") return [[key, value]];
  if (Array.isArray(value)) return value.flatMap((item) => collectStrings(item, key));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => collectStrings(v, k));
  }
  return [];
}

it.each(sets)("%s parse, cover all 5 tenants and have unique IDs", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  covers(rows, "tenantId", allTenantIds);
  for (const row of rows) {
    expect(schema.safeParse(row).error, row.id || name).toBeUndefined();
  }
});

it("covers every M63 category, audience, kind, priority, status, visibility and decision", () => {
  covers(
    S.SERVICE_CATALOGUE_ITEMS,
    "category",
    C.ServiceCatalogueItemSchema.shape.category.options,
  );
  const audiences = new Set(S.SERVICE_CATALOGUE_ITEMS.flatMap((item) => item.audience));
  expect(audiences).toEqual(new Set(["learner", "guardian", "staff", "public"]));
  expect(S.SERVICE_CATALOGUE_ITEMS.some((item) => item.institutionId === null)).toBe(true);

  covers(S.SERVICE_REQUESTS, "kind", C.ServiceRequestSchema.shape.kind.options);
  covers(S.SERVICE_REQUESTS, "priority", C.ServiceRequestSchema.shape.priority.options);
  covers(S.SERVICE_REQUESTS, "status", C.ServiceRequestSchema.shape.status.options);
  expect(S.SERVICE_REQUESTS.filter((r) => r.slaBreached)).toHaveLength(1);

  const anonGrievances = S.SERVICE_REQUESTS.filter(
    (r) => r.kind === "grievance" && r.anonymous && r.raisedByPersonId === null,
  );
  expect(anonGrievances).toHaveLength(1);
  const [grievance] = anonGrievances;
  expect(grievance?.namedPersonIds.length).toBeGreaterThan(0);
  expect(grievance?.assignedToStaffProfileId).not.toBeNull();

  covers(S2.SERVICE_REQUEST_EVENTS, "kind", C.ServiceRequestEventSchema.shape.kind.options);
  covers(
    S2.SERVICE_REQUEST_EVENTS,
    "visibility",
    C.ServiceRequestEventSchema.shape.visibility.options,
  );

  covers(
    S2.SERVICE_DESK_AI_SUGGESTIONS,
    "kind",
    C.ServiceDeskAiSuggestionSchema.shape.kind.options,
  );
  covers(
    S2.SERVICE_DESK_AI_SUGGESTIONS,
    "decision",
    C.ServiceDeskAiSuggestionSchema.shape.decision.options,
  );
  for (const suggestion of S2.SERVICE_DESK_AI_SUGGESTIONS) {
    if (suggestion.decision !== "pending") {
      expect(suggestion.decidedByStaffProfileId, suggestion.id).not.toBeNull();
      expect(suggestion.decidedAt, suggestion.id).not.toBeNull();
    }
  }
});

it("links catalogue items, requests, events and suggestions within each tenant", () => {
  unique(S.SERVICE_CATALOGUE_ITEMS.map((item) => `${item.tenantId}:${item.code}`));
  for (const item of S.SERVICE_CATALOGUE_ITEMS) {
    if (item.institutionId) ref(INSTITUTIONS, item.institutionId, item.tenantId);
  }

  unique(S.SERVICE_REQUESTS.map((r) => `${r.tenantId}:${r.reference}`));
  for (const req of S.SERVICE_REQUESTS) {
    if (req.catalogueItemId) ref(S.SERVICE_CATALOGUE_ITEMS, req.catalogueItemId, req.tenantId);
    if (req.raisedByPersonId) ref(PEOPLE, req.raisedByPersonId, req.tenantId);
    for (const namedId of req.namedPersonIds) {
      ref(PEOPLE, namedId, req.tenantId);
      const namedStaff = staff.find((p) => p.tenantId === req.tenantId && p.personId === namedId);
      expect(namedStaff, `${req.id}:${namedId}`).toBeDefined();
      const employment = STAFF_EMPLOYMENTS.find(
        (e) => e.tenantId === req.tenantId && e.staffProfileId === namedStaff?.id,
      );
      expect(employment, `${req.id}:${namedId}`).toBeDefined();
    }
    if (req.assignedToStaffProfileId) {
      const assignee = ref(staff, req.assignedToStaffProfileId, req.tenantId);
      expect(req.namedPersonIds, req.id).not.toContain(assignee.personId);
    }
    for (const fileId of req.attachmentFileIds) {
      expect(fileId, req.id).toMatch(/^fil-[a-z0-9-]+$/);
    }
    expectInCalendarYear(req.tenantId, req.createdAt);
    expectInCalendarYear(req.tenantId, req.updatedAt);
    expectInCalendarYear(req.tenantId, req.firstRespondedAt);
    expectInCalendarYear(req.tenantId, req.resolvedAt);
    expectInCalendarYear(req.tenantId, req.dueBy);
  }

  const statusEventsByRequest = new Map<string, C.ServiceRequestEvent[]>();
  for (const event of S2.SERVICE_REQUEST_EVENTS) {
    const req = ref(S.SERVICE_REQUESTS, event.serviceRequestId, event.tenantId);
    if (event.actorPersonId) ref(PEOPLE, event.actorPersonId, event.tenantId);
    expectInCalendarYear(event.tenantId, event.createdAt);
    expect(event.createdAt >= req.createdAt, event.id).toBe(true);
    expect(event.createdAt <= req.updatedAt, event.id).toBe(true);
    if (event.kind === "status_change") {
      const list = statusEventsByRequest.get(req.id) ?? [];
      list.push(event);
      statusEventsByRequest.set(req.id, list);
    }
  }
  for (const [reqId, changes] of statusEventsByRequest) {
    const req = S.SERVICE_REQUESTS.find((r) => r.id === reqId);
    if (!req) throw new Error(`Missing request ${reqId}`);
    const ordered = [...changes].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    let expectedStatus: C.ServiceRequest["status"] = "open";
    for (const change of ordered) {
      expect(change.fromStatus, change.id).toBe(expectedStatus);
      if (!change.toStatus) throw new Error(`Missing toStatus on ${change.id}`);
      expectedStatus = change.toStatus;
    }
    expect(expectedStatus, reqId).toBe(req.status);
  }

  for (const suggestion of S2.SERVICE_DESK_AI_SUGGESTIONS) {
    const req = ref(S.SERVICE_REQUESTS, suggestion.serviceRequestId, suggestion.tenantId);
    expect(req.kind, suggestion.id).not.toBe("grievance");
    if (suggestion.suggestedCatalogueItemId) {
      ref(S.SERVICE_CATALOGUE_ITEMS, suggestion.suggestedCatalogueItemId, suggestion.tenantId);
    }
    if (suggestion.decidedByStaffProfileId) {
      ref(staff, suggestion.decidedByStaffProfileId, suggestion.tenantId);
    }
    expectInCalendarYear(suggestion.tenantId, suggestion.createdAt);
    expectInCalendarYear(suggestion.tenantId, suggestion.decidedAt);
    expect(suggestion.createdAt >= req.createdAt, suggestion.id).toBe(true);
  }
});

it("keeps grievance bodies, named people, protected traits, URLs and emails out of texts", () => {
  const grievanceBodies = S.SERVICE_REQUESTS.filter((r) => r.kind === "grievance").map((r) => {
    if (r.body === null) throw new Error("Expected a readable demo grievance body");
    return r.body.toLowerCase();
  });
  const namedTokens = S.SERVICE_REQUESTS.flatMap((r) => r.namedPersonIds).flatMap((personId) => {
    const person = PEOPLE.find((p) => p.id === personId);
    if (!person) return [];
    const names = [person.legalName, ...(person.preferredName ? [person.preferredName] : [])];
    return names.flatMap((n) => [n, ...n.split(/\s+/)]);
  });
  const namedPatterns = namedTokens.map((token) => new RegExp(`\\b${token}\\b`, "i"));

  const traits = [
    "age",
    "gender",
    "female",
    "male",
    "woman",
    "man",
    "photo",
    "religion",
    "caste",
    "disability",
    "disabled",
    "marital",
    "married",
    "pregnant",
    "race",
    "ethnicity",
  ];
  const protectedTrait = new RegExp(`\\b(${traits.join("|")})\\b`, "i");

  const eventTexts: [string, string][] = S2.SERVICE_REQUEST_EVENTS.flatMap((e) =>
    e.text ? [[e.id, e.text]] : [],
  );
  const suggestionTexts: [string, string][] = S2.SERVICE_DESK_AI_SUGGESTIONS.flatMap((s) => [
    ...(s.draftText ? ([[s.id, s.draftText]] as [string, string][]) : []),
    ...s.reasons.map((reason): [string, string] => [s.id, reason]),
  ]);

  for (const [id, text] of [...eventTexts, ...suggestionTexts]) {
    const lower = text.toLowerCase();
    for (const body of grievanceBodies) {
      expect(lower, id).not.toContain(body);
    }
    for (const pattern of namedPatterns) {
      expect(text, id).not.toMatch(pattern);
    }
  }
  for (const [id, text] of suggestionTexts) {
    expect(text, id).not.toMatch(protectedTrait);
  }

  for (const [, , rows] of sets) {
    for (const [key, value] of collectStrings(rows)) {
      expect(value, `${key}: ${value}`).not.toMatch(/https?:\/\/|www\./i);
      expect(value, `${key}: ${value}`).not.toMatch(/@/);
      expect(value, `${key}: ${value}`).not.toMatch(/\d{5,}/);
    }
  }
});
