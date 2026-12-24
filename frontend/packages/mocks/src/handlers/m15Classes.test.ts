import {
  ClassGroupCopyResultSchema,
  SubjectOfferingsResultSchema,
  TeacherSchema,
  pageSchema,
  type AcademicCalendar,
  type ClassGroup,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CALENDAR,
  CLASS_GROUP,
  INSTITUTION,
  OFFERING,
  PROGRAM,
  SUBJECT,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

async function send(method: string, path: string, body?: unknown, user: string = USER.rvHelen) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
    },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const data = answer.status === 204 ? null : await answer.json();
  return { status: answer.status, data, path: data?.error?.details?.[0]?.path };
}

const groupOf = (id: string) => mockDb.classGroups.find((row) => row.id === id)!;
const tom = () => groupOf(CLASS_GROUP.rvNorthYearNine).homeroomStaffProfileId!;

const FIXED = ["id", "tenantId", "institutionId", "createdAt", "updatedAt"];
const inputOf = (group: ClassGroup) =>
  Object.fromEntries(Object.entries(group).filter(([key]) => !FIXED.includes(key)));

const NEXT_YEAR = "cal-rv-2027";
const addNextYear = () =>
  (mockDb.calendars as AcademicCalendar[]).push({
    id: NEXT_YEAR,
    tenantId: TENANT.riverside,
    institutionId: INSTITUTION.riversideSchool,
    academicYear: "2027-28",
    startsOn: "2027-09-01",
    endsOn: "2028-07-21",
    periods: [],
    holidays: [],
    displayCalendar: "gregory",
  });

describe("M15 classes, subjects and teachers", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("lists current staff to managers only", async () => {
    const page = pageSchema(TeacherSchema).parse((await send("GET", "/teachers")).data);
    expect(page.items.map((row) => row.name)).toEqual(
      expect.arrayContaining(["Amira Shah", "Helen Carter", "Thomas Walsh"]),
    );
    const profile = mockDb.roleProfiles.findIndex((row) => row.id === tom());
    mockDb.roleProfiles[profile] = {
      ...mockDb.roleProfiles[profile]!,
      effectiveTo: mockDb.roleProfiles[profile]!.effectiveFrom,
    };
    const later = await send("GET", "/teachers");
    expect(later.data.total).toBe(page.total - 1);
    expect((await send("GET", "/teachers", undefined, USER.rvAmira)).status).toBe(403);
  });

  it("changes a class group, but not its year, program or a level with learners", async () => {
    const path = `/class-groups/${CLASS_GROUP.rvSouthYearFive}`;
    const input = inputOf(groupOf(CLASS_GROUP.rvSouthYearFive));
    expect((await send("PUT", path, { ...input, name: "Five Blue" })).data.name).toBe("Five Blue");
    for (const [change, status, where] of [
      [{ code: "y7" }, 409, "code"],
      [{ yearLevelId: null }, 409, "yearLevelId"],
      [{ academicYearId: CALENDAR.littleSteps }, 400, "academicYearId"],
      [{ programId: PROGRAM.littleSteps }, 400, "programId"],
      [{ campusId: "cmp-ls-main" }, 400, "campusId"],
      [{ homeroomStaffProfileId: "rp-x" }, 400, "homeroomStaffProfileId"],
    ] as const) {
      const answer = await send("PUT", path, { ...input, ...change });
      expect([answer.status, answer.path]).toEqual([status, where]);
    }
    expect((await send("PUT", `/class-groups/${CLASS_GROUP.lsExplorer}`, input)).status).toBe(404);
  });

  it("copies class groups and subjects without teachers", async () => {
    addNextYear();
    const body = {
      academicYearId: NEXT_YEAR,
      classGroupIds: [CLASS_GROUP.rvSouthYearFive, CLASS_GROUP.rvSouthYearSeven],
      withSubjects: true,
    };
    const saved = await send("POST", "/class-groups/copy", body);
    expect(saved.status).toBe(201);
    const { classGroups, subjectOfferings } = ClassGroupCopyResultSchema.parse(saved.data);
    expect(classGroups.map((row) => row.homeroomStaffProfileId)).toEqual([null, null]);
    expect(subjectOfferings).toHaveLength(4);
    expect(subjectOfferings.every((row) => row.staffProfileIds.length === 0)).toBe(true);
    expect((await send("POST", "/class-groups/copy", body)).path).toBe("classGroupIds.0");
  });

  it("gives subjects to a class, changes and removes them", async () => {
    const row = {
      subjectId: SUBJECT.rvHistory,
      periodId: "per-rv-aut",
      staffProfileIds: [tom()],
      weeklyPeriods: 3,
    };
    const give = (...offerings: object[]) =>
      send("POST", "/subject-offerings", { classGroupId: CLASS_GROUP.rvSouthYearFive, offerings });
    const saved = await give(row, { ...row, periodId: "per-rv-spr", staffProfileIds: [] });
    const [first, second] = SubjectOfferingsResultSchema.parse(saved.data).subjectOfferings;
    expect(saved.status).toBe(201);
    for (const [change, status, where] of [
      [{ periodId: null }, 409, "offerings.0.subjectId"],
      [{ periodId: "per-x" }, 400, "offerings.0.periodId"],
      [{ subjectId: SUBJECT.lsStory }, 400, "offerings.0.subjectId"],
      [{ staffProfileIds: ["rp-x"], periodId: "per-rv-sum" }, 400, "offerings.0.staffProfileIds"],
    ] as const) {
      const answer = await give({ ...row, ...change });
      expect([answer.status, answer.path]).toEqual([status, where]);
    }
    const listed = await send(
      "GET",
      `/subject-offerings?classGroupId=${CLASS_GROUP.rvSouthYearFive}`,
    );
    expect(listed.data.total).toBe(4);
    const path = `/subject-offerings/${second!.id}`;
    const edit = { periodId: "per-rv-spr", staffProfileIds: [tom()], weeklyPeriods: null };
    expect((await send("PUT", path, edit)).data.staffProfileIds).toEqual([tom()]);
    expect((await send("PUT", path, { ...edit, periodId: null })).path).toBe("periodId");
    expect((await send("DELETE", `/subject-offerings/${first!.id}`)).status).toBe(204);
    expect((await send("DELETE", `/subject-offerings/${first!.id}`)).status).toBe(404);
    const used = await send("DELETE", `/subject-offerings/${OFFERING.rvSouthYearFive[0]}`);
    expect([used.status, used.path]).toEqual([409, "subjectOfferingId"]);
    expect((await send("DELETE", path, undefined, USER.rvAmira)).status).toBe(403);
  });
});
