import type { DuplicateCheckInput, Enrolment, EnrolmentInput, Learner } from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { reservations } from "./m12Seats";
import { invalid, upsert } from "./m15Writes";
import { appendAudit, newId } from "./write";
const PERMISSION = "m13.learner.manage";
export const conflict = (path: string, message: string): never => {
  throw new ApiFailure("conflict", [{ path, message }]);
};
export const audit = (viewer: Viewer, action: string, id: string, fields: readonly string[]) =>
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

export function matchesOf(viewer: Viewer, { legalName, dateOfBirth }: DuplicateCheckInput) {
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

export const isMinor = (born: string, today: string) =>
  `${Number(born.slice(0, 4)) + 18}${born.slice(4)}` > today;

export function checkCampus(viewer: Viewer, institutionId: string, campusId: string | null) {
  const known = mockDb.campuses.some(
    (row) => row.id === campusId && row.institutionId === institutionId,
  );
  if (campusId !== null && !known) invalid("campusId", "Campus does not belong to the institution");
  if (!allowedAt(viewer, PERMISSION, institutionId, campusId)) {
    invalid("campusId", "This is not your place");
  }
}

export function checkNumber(institutionId: string, number: string, ownId = "") {
  const taken = mockDb.learners.some(
    (row) =>
      row.institutionId === institutionId &&
      row.id !== ownId &&
      row.learnerNumber.toLowerCase() === number.toLowerCase(),
  );
  if (taken) conflict("learnerNumber", "This number already exists in the institution");
}

export function checkDates(born: string | undefined, admission: string, today: string) {
  if (born !== undefined && (born < "1900-01-01" || born > today)) {
    invalid("dateOfBirth", "Not a possible date of birth");
  }
  if (admission < (born ?? "1900-01-01")) {
    invalid("admissionDate", "Admission is before the date of birth");
  }
}

/** Checks an enrolment and returns the row to store; `at` is its path inside the request body. */
export function enrolmentOf(
  viewer: Viewer,
  learner: Learner,
  input: EnrolmentInput,
  at: string,
  offerId?: string,
  sourceId?: string,
) {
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
  const active = ofTenant(mockDb.enrolments, viewer.tenantId).filter(
    (row) => row.status === "active" && row.id !== sourceId,
  );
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
  if (
    group.capacity !== null &&
    inGroup.length + reservations(viewer.tenantId, group.id, offerId) >= group.capacity
  ) {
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

export async function storeEnrolment(viewer: Viewer, row: Enrolment) {
  mockDb.enrolments = upsert(mockDb.enrolments, row);
  const fields = ["learnerId", "classGroupId", "rollNumber", "effectiveFrom"];
  await audit(viewer, "enrolment.created", row.id, fields);
}
