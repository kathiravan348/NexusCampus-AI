import {
  DuplicateCheckInputSchema,
  EnrolmentInputSchema,
  LearnerInputSchema,
  LearnerUpdateSchema,
  type DuplicateCheckInput,
  type Enrolment,
  type EnrolmentInput,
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
import { learnerAccess, maskLearner } from "./m13";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Learners are created, corrected and enrolled (NEX-793): the same answers as `m13/writes.py`. */

const PERMISSION = "m13.learner.manage";
const MANAGE = { module: "M13", permission: PERMISSION } as const;
const CONTACT = ["dateOfBirth", "email", "phone"] as const;

const conflict = (path: string, message: string): never => {
  throw new ApiFailure("conflict", [{ path, message }]);
};
const audit = (viewer: Viewer, action: string, id: string, fields: readonly string[]) =>
  appendAudit(viewer, {
    module: "M13",
    action: `m13.${action}`,
    targetType: action.split(".")[0]!,
    targetId: id,
    fields,
  });

const parts = (name: string) =>
  new Set(name.toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean));
function sameName(one: string, other: string) {
  const [a, b] = [parts(one), parts(other)];
  const within = (x: Set<string>, y: Set<string>) => [...x].every((part) => y.has(part));
  return a.size > 0 && b.size > 0 && (within(a, b) || within(b, a));
}

function matchesOf(viewer: Viewer, { legalName, dateOfBirth }: DuplicateCheckInput) {
  const people = new Map(ofTenant(mockDb.people, viewer.tenantId).map((row) => [row.id, row]));
  return ofTenant(mockDb.learners, viewer.tenantId).flatMap((row) => {
    const person = people.get(row.personId);
    return person?.dateOfBirth === dateOfBirth && sameName(person.legalName, legalName)
      ? [
          {
            learnerId: row.id,
            name: person.legalName,
            learnerNumber: row.learnerNumber,
            status: row.status,
          },
        ]
      : [];
  });
}

const isMinor = (born: string, today: string) =>
  `${Number(born.slice(0, 4)) + 18}${born.slice(4)}` > today;

function checkCampus(viewer: Viewer, institutionId: string, campusId: string | null) {
  const known = mockDb.campuses.some(
    (row) => row.id === campusId && row.institutionId === institutionId,
  );
  if (campusId !== null && !known) invalid("campusId", "Campus does not belong to the institution");
  if (!allowedAt(viewer, PERMISSION, institutionId, campusId)) {
    invalid("campusId", "This is not your place");
  }
}

function checkNumber(institutionId: string, number: string, ownId = "") {
  const taken = mockDb.learners.some(
    (row) =>
      row.institutionId === institutionId &&
      row.id !== ownId &&
      row.learnerNumber.toLowerCase() === number.toLowerCase(),
  );
  if (taken) conflict("learnerNumber", "This number already exists in the institution");
}

function checkDates(born: string | undefined, admission: string, today: string) {
  if (born !== undefined && (born < "1900-01-01" || born > today)) {
    invalid("dateOfBirth", "Not a possible date of birth");
  }
  if (admission < (born ?? "1900-01-01")) {
    invalid("admissionDate", "Admission is before the date of birth");
  }
}

/** Checks an enrolment and returns the row to store; `at` is its path inside the request body. */
function enrolmentOf(viewer: Viewer, learner: Learner, input: EnrolmentInput, at: string) {
  if (learner.leftOn !== null) conflict("status", "The learner has left");
  const group = ofTenant(mockDb.classGroups, viewer.tenantId).find(
    (row) => row.id === input.classGroupId && row.institutionId === learner.institutionId,
  );
  if (
    !group ||
    !allowedAt(viewer, PERMISSION, group.institutionId, group.campusId ?? learner.campusId)
  ) {
    return invalid(`${at}classGroupId`, "Class group does not belong to the learner's institution");
  }
  const year = mockDb.calendars.find((row) => row.id === group.academicYearId)!;
  const { effectiveFrom, rollNumber } = input;
  if (
    effectiveFrom < year.startsOn ||
    effectiveFrom < learner.admissionDate ||
    effectiveFrom > year.endsOn
  ) {
    invalid(`${at}effectiveFrom`, "The day is outside the academic year or before admission");
  }
  const active = mockDb.enrolments.filter((row) => row.status === "active");
  const twice = active.some(
    (row) =>
      row.learnerId === learner.id &&
      row.programId === group.programId &&
      row.academicYearId === group.academicYearId,
  );
  if (twice) {
    conflict(`${at}classGroupId`, "The learner is already in a class of this program and year");
  }
  const inGroup = active.filter((row) => row.classGroupId === group.id);
  if (group.capacity !== null && inGroup.length >= group.capacity) {
    conflict(`${at}capacity`, "The class group is full");
  }
  if (
    rollNumber !== null &&
    inGroup.some((row) => row.rollNumber?.toLowerCase() === rollNumber.toLowerCase())
  ) {
    conflict(`${at}rollNumber`, "This roll number is in use in the class group");
  }
  const now = new Date().toISOString();
  return {
    id: newId("enr"),
    tenantId: viewer.tenantId,
    learnerId: learner.id,
    academicYearId: group.academicYearId,
    programId: group.programId,
    yearLevelId: group.yearLevelId,
    classGroupId: group.id,
    rollNumber,
    status: "active",
    effectiveFrom,
    effectiveTo: null,
    createdAt: now,
    updatedAt: now,
  } satisfies Enrolment;
}

async function storeEnrolment(viewer: Viewer, row: Enrolment) {
  mockDb.enrolments = upsert(mockDb.enrolments, row);
  const fields = ["learnerId", "classGroupId", "rollNumber", "effectiveFrom"];
  await audit(viewer, "enrolment.created", row.id, fields);
}

function shown(viewer: Viewer, row: Learner) {
  return maskLearner(row, viewer, learnerAccess(viewer).family);
}

async function create(viewer: Viewer, input: LearnerInput) {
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
