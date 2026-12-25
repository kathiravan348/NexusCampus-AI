import {
  GuardianInputSchema,
  FamilyPaperInputSchema,
  GuardianEditSchema,
  HouseholdInputSchema,
  PickupInputSchema,
  PickupEndSchema,
  LiftInputSchema,
  type Person,
  type GuardianRelationship,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid, own, upsert } from "./m15Writes";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

import { familyPaper } from "./m14Paper";
const manage = { module: "M14", permission: "m14.family.manage" } as const;
const blocked = "court_restricted";
function conflict(path: string): never {
  throw new ApiFailure("conflict", [{ path, message: "Conflicting record" }]);
}
function other(v: Viewer, id: string) {
  if (id === v.personId) throw new ApiFailure("forbidden");
}
function place(v: Viewer, id: string) {
  const rows = ofTenant(db.learners, v.tenantId).filter((r) => r.personId === id);
  if (!rows[0] || rows.some((r) => !allowedAt(v, manage.permission, r.institutionId, r.campusId)))
    throw new ApiFailure("not_found");
  other(v, id);
  return rows[0];
}
function restrict(v: Viewer, id: string) {
  place(v, id);
  for (const l of ofTenant(db.learners, v.tenantId)) {
    if (
      l.personId === id &&
      !allowedAt(v, "m14.family.read_restricted", l.institutionId, l.campusId)
    )
      throw new ApiFailure("forbidden");
  }
}
function adult(v: Viewer, id: string) {
  other(v, id);
  const p = own(db.people, v, id);
  if (p.isMinor || p.retentionState !== "active") throw new ApiFailure("not_found");
  return p;
}
async function saved(viewer: Viewer, action: string, id: string, data: object) {
  await appendAudit(viewer, {
    module: "M14",
    action: "m14." + action,
    targetType: action.split(".")[0]!,
    targetId: id,
    fields: Object.keys(data),
  });
  return json({ id }, action.endsWith(".create") ? 201 : 200);
}
async function house(v: Viewer, request: Request, id?: string) {
  const data = await readBody(request, HouseholdInputSchema);
  const old = id ? own(db.households, v, id) : null;
  for (const child of [...data.learnerPersonIds, ...(old?.learnerPersonIds ?? [])]) place(v, child);
  for (const person of data.guardianPersonIds) {
    adult(v, person);
    if (data.learnerPersonIds.includes(person)) invalid("guardianPersonIds", "Invalid guardian");
  }
  const now = new Date().toISOString();
  const row = {
    ...data,
    id: id ?? newId("hh"),
    tenantId: v.tenantId,
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
  };
  db.households = upsert(db.households, row);
  return saved(v, id ? "household.update" : "household.create", row.id, data);
}
function check(v: Viewer, row: GuardianRelationship, person: Person) {
  const today = tenantDate(v.tenantId);
  for (const old of ofTenant(db.guardianRelationships, v.tenantId)) {
    if (old.id === row.id || old.learnerPersonId !== row.learnerPersonId) continue;
    const p = own(db.people, v, old.guardianPersonId);
    const same = p.id === person.id;
    const shared =
      (p.phone && p.phone === person.phone) ||
      (p.email && p.email.toLowerCase() === person.email?.toLowerCase());
    const overlap =
      (!old.effectiveTo || old.effectiveTo >= row.effectiveFrom) &&
      (!row.effectiveTo || row.effectiveTo >= old.effectiveFrom);
    if (
      ((same || shared) && old.pickupRight === blocked) ||
      (same &&
        (overlap ||
          (row.pickupRight === blocked && (!old.effectiveTo || old.effectiveTo >= today))))
    )
      conflict("guardianPersonId");
  }
  if (row.pickupRight === blocked) {
    restrict(v, row.learnerPersonId);
    if (
      ofTenant(db.authorisedPickups, v.tenantId).some(
        (p) =>
          p.learnerPersonId === row.learnerPersonId &&
          p.phone === person.phone &&
          (!p.validTo || p.validTo >= today),
      )
    )
      conflict("phone");
  }
}
export const m14WriteHandlers = [
  writeRoute("post", "/family-print", manage, async ({ viewer: v, request }) => {
    const data = await readBody(request, FamilyPaperInputSchema);
    const learner = place(v, data.learnerPersonId);
    const paper = familyPaper(v, learner, data.kind);
    await appendAudit(v, {
      module: "M14",
      action: "m14.print." + data.kind,
      targetId: learner.id,
      targetType: "learner",
      fields: Object.keys(data),
    });
    return json(paper, 200);
  }),
  writeRoute("post", "/households", manage, ({ viewer, request }) => house(viewer, request)),
  writeRoute("put", "/households/:id", manage, ({ viewer, request, params }) =>
    house(viewer, request, params["id"]),
  ),
  writeRoute("post", "/guardian-relationships", manage, async ({ viewer: v, request }) => {
    const data = await readBody(request, GuardianInputSchema);
    return createGuardian(v, data);
  }),
  writeRoute(
    "put",
    "/guardian-relationships/:id",
    manage,
    async ({ viewer: v, request, params }) => {
      const data = await readBody(request, GuardianEditSchema);
      const old = own(db.guardianRelationships, v, params["id"]);
      place(v, old.learnerPersonId);
      const p = adult(v, old.guardianPersonId);
      if (old.effectiveTo && old.effectiveTo < tenantDate(v.tenantId)) conflict("effectiveTo");
      if (old.pickupRight === blocked && data.pickupRight !== blocked) conflict("pickupRight");
      const row = { ...old, ...data, updatedAt: new Date().toISOString() };
      check(v, row, p);
      db.guardianRelationships = upsert(db.guardianRelationships, row);
      return saved(v, "guardianRelationship.update", row.id, data);
    },
  ),
  writeRoute(
    "post",
    "/guardian-relationships/:id/lift-restriction",
    manage,
    async ({ viewer: v, request, params }) => {
      const data = await readBody(request, LiftInputSchema);
      const old = own(db.guardianRelationships, v, params["id"]);
      other(v, old.guardianPersonId);
      restrict(v, old.learnerPersonId);
      if (!old.courtOrderNote) conflict("pickupRight");
      db.courtRestrictionEnds.push({
        tenantId: v.tenantId,
        relationshipId: old.id,
        staffPersonId: v.personId,
        proof: data.proof,
        oldNote: old.courtOrderNote,
        endedOn: tenantDate(v.tenantId),
      });
      db.guardianRelationships = upsert(db.guardianRelationships, {
        ...old,
        pickupRight: data.pickupRight,
        courtOrderNote: null,
        updatedAt: new Date().toISOString(),
      });
      return saved(v, "guardianRelationship.lift", old.id, data);
    },
  ),
  writeRoute("post", "/authorised-pickups", manage, async ({ viewer: v, request }) => {
    const data = await readBody(request, PickupInputSchema);
    place(v, data.learnerPersonId);
    if (
      ofTenant(db.guardianRelationships, v.tenantId).some(
        (r) =>
          r.learnerPersonId === data.learnerPersonId &&
          r.pickupRight === blocked &&
          own(db.people, v, r.guardianPersonId).phone === data.phone,
      )
    )
      conflict("phone");
    const row = {
      ...data,
      id: newId("ap"),
      tenantId: v.tenantId,
      addedByPersonId: v.personId,
      createdAt: new Date().toISOString(),
    };
    db.authorisedPickups = upsert(db.authorisedPickups, row);
    return saved(v, "authorisedPickup.create", row.id, data);
  }),
  writeRoute("put", "/authorised-pickups/:id", manage, async ({ viewer: v, request, params }) => {
    const data = await readBody(request, PickupEndSchema);
    const old = own(db.authorisedPickups, v, params["id"]);
    place(v, old.learnerPersonId);
    if (data.validTo < old.validFrom || (old.validTo && old.validTo < data.validTo))
      invalid("validTo", "Invalid date");
    db.authorisedPickups = upsert(db.authorisedPickups, { ...old, ...data });
    return saved(v, "authorisedPickup.end", old.id, data);
  }),
];
export async function createGuardian(
  v: Viewer,
  data: ReturnType<typeof GuardianInputSchema.parse>,
) {
  const { newGuardian: n, guardianPersonId, learnerPersonId, ...fields } = data;
  const learner = place(v, learnerPersonId);
  const { tenantId } = v;
  const now = new Date().toISOString();
  const stamps = { tenantId, createdAt: now, updatedAt: now };
  let p: Person;
  if (n) {
    const matches = ofTenant(db.people, tenantId).filter(
      (r) =>
        (n.phone && n.phone === r.phone) ||
        (n.email && n.email.toLowerCase() === r.email?.toLowerCase()),
    );
    matches.forEach((r) => other(v, r.id));
    if (matches.length && !n.confirmedDistinct) conflict("newGuardian");
    p = {
      ...stamps,
      id: newId("per"),
      legalName: n.legalName,
      email: n.email,
      phone: n.phone,
      isMinor: false,
      preferredLocale: null,
      dateOfBirth: null,
      preferredName: null,
      retentionState: "active",
    };
  } else p = adult(v, guardianPersonId!);
  const row = { ...stamps, ...fields, id: newId("gr"), learnerPersonId, guardianPersonId: p.id };
  check(v, row, p);
  if (n) db.people = upsert(db.people, p);
  if (
    !ofTenant(db.roleProfiles, tenantId).some(
      (r) =>
        r.personId === p.id &&
        r.kind === "guardian" &&
        r.institutionId === learner.institutionId &&
        !r.effectiveTo,
    )
  )
    db.roleProfiles = upsert(db.roleProfiles, {
      ...stamps,
      id: newId("rp"),
      personId: p.id,
      kind: "guardian",
      institutionId: learner.institutionId,
      campusId: learner.campusId,
      academicYearId: null,
      status: "active",
      effectiveFrom: fields.effectiveFrom,
      effectiveTo: null,
    });
  if (
    !ofTenant(db.guardianLinks, tenantId).some(
      (r) => r.guardianPersonId === p.id && r.learnerPersonId === learnerPersonId,
    )
  )
    db.guardianLinks = [...db.guardianLinks, { tenantId, guardianPersonId: p.id, learnerPersonId }];
  db.guardianRelationships = upsert(db.guardianRelationships, row);
  return saved(v, "guardianRelationship.create", row.id, data);
}
