import {
  DuplicateCheckInputSchema,
  EnrolmentInputSchema,
  LearnerInputSchema,
  LearnerUpdateSchema,
  LearnerChangeSchema,
  type Learner,
  type LearnerInput,
  type LearnerUpdate,
  type Person,
  type RoleProfile,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid, own, upsert } from "./m15Writes";
import { change } from "./m13Changes";
import { learnerAccess, maskLearner } from "./m13";
import { json, newId, readBody, writeRoute } from "./write";

/* Learners are created, corrected and enrolled (NEX-793): the same answers as `m13/writes.py`. */

const PERMISSION = "m13.learner.manage";
const MANAGE = { module: "M13", permission: PERMISSION } as const;
const CONTACT = ["dateOfBirth", "email", "phone"] as const;

import {
  conflict,
  audit,
  matchesOf,
  isMinor,
  checkCampus,
  checkNumber,
  checkDates,
  enrolmentOf,
  storeEnrolment,
} from "./m13WritesShared";
function shown(viewer: Viewer, row: Learner) {
  return maskLearner(row, viewer, learnerAccess(viewer).family);
}

export async function create(viewer: Viewer, input: LearnerInput) {
  const { tenantId } = viewer;
  if (!ofTenant(mockDb.institutions, tenantId).some((row) => row.id === input.institutionId)) {
    invalid("institutionId", "Institution does not belong to this tenant");
  }
  checkCampus(viewer, input.institutionId, input.campusId);
  const today = tenantDate(tenantId);
  checkDates(input.dateOfBirth, input.admissionDate, today);
  checkNumber(input.institutionId, input.learnerNumber);
  if (!input.isAnotherPerson && matchesOf(viewer, input).length > 0) {
    conflict("person", "A learner with this name and date of birth exists");
  }
  const now = new Date().toISOString();
  const stamps = { tenantId, createdAt: now, updatedAt: now };
  const person: Person = {
    id: newId("per"),
    legalName: input.legalName,
    preferredName: input.preferredName,
    dateOfBirth: input.dateOfBirth,
    isMinor: isMinor(input.dateOfBirth, today),
    email: input.email,
    phone: input.phone,
    preferredLocale: null,
    retentionState: "active",
    ...stamps,
  };
  const profile: RoleProfile = {
    id: newId("rp"),
    personId: person.id,
    institutionId: input.institutionId,
    campusId: input.campusId,
    kind: "learner",
    academicYearId: null,
    effectiveFrom: input.admissionDate,
    effectiveTo: null,
    status: "active",
    ...stamps,
  };
  const learner: Learner = {
    id: newId("lrn"),
    institutionId: input.institutionId,
    campusId: input.campusId,
    personId: person.id,
    roleProfileId: profile.id,
    learnerNumber: input.learnerNumber,
    admissionDate: input.admissionDate,
    status: "enrolled",
    leftOn: null,
    healthFlags: [],
    customFields: {},
    retentionState: "active",
    ...stamps,
  };
  // Everything is checked before anything is stored: all or none.
  const enrolment = input.enrolment && enrolmentOf(viewer, learner, input.enrolment, "enrolment.");
  mockDb.people = upsert(mockDb.people, person);
  mockDb.roleProfiles = upsert(mockDb.roleProfiles, profile);
  mockDb.learners = upsert(mockDb.learners, learner);
  const given = CONTACT.filter((name) => input[name] !== null);
  await audit(viewer, "learner.created", learner.id, [
    "legalName",
    "preferredName",
    ...given,
    "campusId",
    "learnerNumber",
    "admissionDate",
  ]);
  if (enrolment) await storeEnrolment(viewer, enrolment);
  return { learner: shown(viewer, learner), enrolment };
}

function managed(viewer: Viewer, id: string | undefined): Learner {
  const row = own(mockDb.learners, viewer, id);
  if (!allowedAt(viewer, PERMISSION, row.institutionId, row.campusId)) {
    throw new ApiFailure("not_found");
  }
  return row;
}

async function update(viewer: Viewer, old: Learner, input: LearnerUpdate) {
  const person = own(mockDb.people, viewer, old.personId);
  if (old.retentionState !== "active") conflict("retentionState", "This record is archived");
  if (input.campusId !== old.campusId) checkCampus(viewer, old.institutionId, input.campusId);
  const sent = CONTACT.filter((name) => input[name] !== undefined);
  if (sent[0] && person.isMinor && !viewer.permissions.has("m02.person.read_restricted")) {
    invalid(sent[0], "You may not see or change this field of a child");
  }
  const today = tenantDate(viewer.tenantId);
  checkDates(input.dateOfBirth, input.admissionDate, today);
  if (old.leftOn !== null && input.admissionDate > old.leftOn) {
    invalid("admissionDate", "Admission is after the last day");
  }
  const first = mockDb.enrolments
    .filter((row) => row.learnerId === old.id)
    .map((row) => row.effectiveFrom)
    .sort()[0];
  if (
    first !== undefined &&
    input.admissionDate > first &&
    input.admissionDate > old.admissionDate
  ) {
    invalid("admissionDate", "The learner was in a class before this day");
  }
  checkNumber(old.institutionId, input.learnerNumber, old.id);
  const { campusId, learnerNumber, admissionDate, ...personal } = input;
  const before: Record<string, unknown> = { ...person, ...old };
  const changed = Object.entries(input)
    .filter(([name, value]) => value !== undefined && before[name] !== value)
    .map(([name]) => name);
  if (changed.length === 0) return shown(viewer, old);
  const updatedAt = new Date().toISOString();
  const born = input.dateOfBirth ?? person.dateOfBirth;
  mockDb.people = upsert(mockDb.people, {
    ...person,
    ...Object.fromEntries(Object.entries(personal).filter(([, value]) => value !== undefined)),
    isMinor: born === null ? person.isMinor : isMinor(born, today),
    updatedAt,
  });
  mockDb.roleProfiles = mockDb.roleProfiles.map((row) =>
    row.id === old.roleProfileId
      ? {
          ...row,
          campusId,
          effectiveFrom:
            row.effectiveFrom === old.admissionDate ? admissionDate : row.effectiveFrom,
        }
      : row,
  );
  const learner = { ...old, campusId, learnerNumber, admissionDate, updatedAt };
  mockDb.learners = upsert(mockDb.learners, learner);
  await audit(viewer, "learner.updated", old.id, changed);
  return shown(viewer, learner);
}

export const m13WriteHandlers = [
  writeRoute("post", "/learners/:id/changes", MANAGE, async ({ viewer, params, request }) => {
    const data = await readBody(request, LearnerChangeSchema);
    return json(shown(viewer, await change(viewer, managed(viewer, params["id"]), data)), 200);
  }),
  writeRoute("post", "/learners/duplicate-check", MANAGE, async ({ viewer, request }) =>
    json({ matches: matchesOf(viewer, await readBody(request, DuplicateCheckInputSchema)) }, 200),
  ),
  writeRoute("post", "/learners", MANAGE, async ({ viewer, request }) =>
    json(await create(viewer, await readBody(request, LearnerInputSchema)), 201),
  ),
  writeRoute("put", "/learners/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, LearnerUpdateSchema);
    return json(await update(viewer, managed(viewer, params["id"]), input), 200);
  }),
  writeRoute("post", "/learners/:id/enrolments", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, EnrolmentInputSchema);
    const row = enrolmentOf(viewer, managed(viewer, params["id"]), input, "");
    await storeEnrolment(viewer, row);
    return json(row, 201);
  }),
];
