import { LearnerCreatedSchema, LearnerMatchesSchema, LearnerSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CLASS_GROUP, INSTITUTION, TENANT, USER } from "../fixtures";
import { server } from "../node";

async function send(method: string, path: string, body: unknown, user: string = USER.rvHelen) {
  const answer = await fetch(`http://localhost/api/v1/learners${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TENANT.riverside,
      [MOCK_HEADER.user]: user,
    },
    body: JSON.stringify(body),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data?.error?.details?.[0]?.path };
}

const NEW = {
  institutionId: INSTITUTION.riversideSchool,
  campusId: null,
  legalName: "Nora Test Lind",
  preferredName: null,
  dateOfBirth: "2016-03-04",
  email: null,
  phone: "+441234567890",
  learnerNumber: "RV-793",
  admissionDate: "2026-09-01",
  enrolment: null,
  isAnotherPerson: false,
};
const ENROL = {
  classGroupId: CLASS_GROUP.rvSouthYearFive,
  rollNumber: "793",
  effectiveFrom: "2026-09-07",
};
const { campusId, legalName, preferredName, learnerNumber, admissionDate } = NEW;
const EDIT = { campusId, legalName, preferredName, learnerNumber, admissionDate };

describe("M13 learner writes", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("keeps seats on leave and rejects stale changes", async () => {
    const saved = await send("POST", "", { ...NEW, enrolment: ENROL });
    const { learner, enrolment } = LearnerCreatedSchema.parse(saved.data);
    const path = "/" + learner.id + "/changes";
    const body = { expectedAt: learner.updatedAt, activeIds: [enrolment!.id], action: "pause" };
    const paused = await send("POST", path, body);
    expect(LearnerSchema.parse(paused.data).status).toBe("on_leave");
    expect((await send("POST", path, { ...body, action: "resume" })).status).toBe(409);
    expect(mockDb.enrolments.find((e) => e.id === enrolment!.id)?.status).toBe("active");
  });
  it("creates and enrols a learner, all or none", async () => {
    const before = mockDb.people.length;
    for (const [change, status, where] of [
      [{ enrolment: { ...ENROL, effectiveFrom: "2026-08-31" } }, 400, "enrolment.effectiveFrom"],
      [{ enrolment: { ...ENROL, classGroupId: "x" } }, 400, "enrolment.classGroupId"],
      [{ institutionId: INSTITUTION.littleSteps }, 400, "institutionId"],
      [{ campusId: "x" }, 400, "campusId"],
      [{ dateOfBirth: "2999-01-01" }, 400, "dateOfBirth"],
      [{ admissionDate: "2010-01-01" }, 400, "admissionDate"],
    ] as const) {
      const answer = await send("POST", "", { ...NEW, ...change });
      expect([answer.status, answer.path]).toEqual([status, where]);
    }
    expect(mockDb.people).toHaveLength(before);

    const saved = await send("POST", "", { ...NEW, enrolment: ENROL });
    expect(saved.status).toBe(201);
    const { learner, enrolment } = LearnerCreatedSchema.parse(saved.data);
    expect(enrolment?.learnerId).toBe(learner.id);
    const person = mockDb.people.find((row) => row.id === learner.personId);
    expect([person?.isMinor, person?.phone]).toEqual([true, NEW.phone]);
    const audits = mockDb.auditEvents.slice(-2).map((row) => row.action);
    expect(audits).toEqual(["m13.learner.created", "m13.enrolment.created"]);

    const twin = { ...NEW, legalName: "LIND, Nora", learnerNumber: "rv-793" };
    expect((await send("POST", "", twin)).path).toBe("learnerNumber");
    twin.learnerNumber = "RV-794";
    const match = await send("POST", "", twin);
    expect([match.status, match.path]).toEqual([409, "person"]);
    const found = await send("POST", "/duplicate-check", {
      legalName: "Nora Lind",
      dateOfBirth: NEW.dateOfBirth,
    });
    expect(LearnerMatchesSchema.parse(found.data).matches[0]?.learnerId).toBe(learner.id);
    const other = await send("POST", "", { ...twin, isAnotherPerson: true });
    const path = `/${other.data.learner.id}/enrolments`;
    expect((await send("POST", path, ENROL)).path).toBe("rollNumber");
    expect((await send("POST", path, { ...ENROL, rollNumber: null })).status).toBe(201);
    const again = await send("POST", path, { ...ENROL, rollNumber: null });
    expect([again.status, again.path]).toEqual([409, "classGroupId"]);
  });

  it("changes a learner and keeps what is not sent", async () => {
    const { learner } = (await send("POST", "", NEW)).data;
    const saved = await send("PUT", `/${learner.id}`, { ...EDIT, learnerNumber: "RV-1" });
    expect(LearnerSchema.parse(saved.data).learnerNumber).toBe("RV-1");
    const person = mockDb.people.find((row) => row.id === learner.personId);
    expect([person?.dateOfBirth, person?.phone]).toEqual([NEW.dateOfBirth, NEW.phone]);
    expect((await send("PUT", "/x", EDIT)).status).toBe(404);
    for (const [method, path, body] of [
      ["POST", "", NEW],
      ["PUT", `/${learner.id}`, EDIT],
      ["POST", `/${learner.id}/enrolments`, ENROL],
    ] as const) {
      expect((await send(method, path, body, USER.rvAmira)).status).toBe(403);
    }
  });
});
