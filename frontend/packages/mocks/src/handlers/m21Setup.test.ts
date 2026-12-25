import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";
import { paperRoster } from "./m21Check";

const TEN = TENANT.littleSteps;
async function send(method: string, path: string, body?: unknown, user: string = USER.lsPriya) {
  const answer = await fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: TEN,
      [MOCK_HEADER.user]: user,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await answer.json();
  return { status: answer.status, data, path: data.error?.details?.[0]?.path };
}

/** Two subjects of one class, a free room and the days of a new exam. */
function setting() {
  const old = mockDb.examPapers.find((row) => row.tenantId === TEN)!;
  const { classGroupId, academicYearId } = mockDb.subjectOfferings.find(
    (row) => row.id === old.subjectOfferingId,
  )!;
  const [one, two] = mockDb.subjectOfferings.filter((row) => row.classGroupId === classGroupId);
  const { institutionId } = mockDb.classGroups.find((row) => row.id === classGroupId)!;
  const roomId = old.roomIds[0]!;
  mockDb.rooms.find((row) => row.id === roomId)!.capacity = null;
  const exam = {
    institutionId,
    academicYearId,
    name: "Half-yearly",
    startsOn: "2026-11-23",
    endsOn: "2026-11-27",
  };
  const paper = {
    subjectOfferingId: one!.id,
    date: "2026-11-23",
    start: "09:00",
    end: "11:00",
    roomIds: [roomId],
    maxMarks: 80,
  };
  return {
    exam,
    paper,
    second: { ...paper, subjectOfferingId: two!.id, start: "11:15", end: "12:15" },
  };
}

function giveExtraTime(learnerId: string) {
  const plan = mockDb.supportPlans[0]!;
  mockDb.supportPlans.push({ ...plan, id: "plan-x", tenantId: TEN, learnerId, status: "active" });
  const extra = mockDb.accommodations.find((row) => row.category === "extra_time")!;
  mockDb.accommodations.push({
    ...extra,
    id: "acc-x",
    tenantId: TEN,
    planId: "plan-x",
    active: true,
    appliesTo: "exams",
    extraTimePercent: 25,
    startOn: "2026-01-01",
    endOn: null,
  });
}

describe("M21 exam setup", () => {
  beforeAll(() => server.listen());
  afterEach(() => resetMockDb());
  afterAll(() => server.close());

  it("refuses what does not fit the year, the exam or the class", async () => {
    const { exam, paper } = setting();
    const made = (await send("POST", "/exams", exam)).data;
    expect(made.status).toBe("planned");
    expect((await send("POST", "/exams", { ...exam, name: "HALF-yearly" })).path).toBe("name");
    const far = { ...exam, name: "Other", endsOn: "2099-01-01" };
    expect((await send("POST", "/exams", far)).path).toBe("endsOn");
    const papers = `/exams/${made.id}/papers`;
    expect((await send("POST", papers, { ...paper, date: "2026-12-01" })).path).toBe("date");
    expect((await send("POST", papers, { ...paper, roomIds: ["none"] })).path).toBe("roomIds");
    const row = (await send("POST", papers, paper)).data;
    expect((await send("POST", papers, paper)).path).toBe("subjectOfferingId");
    const late = { ...exam, startsOn: "2026-11-24" };
    expect((await send("PUT", `/exams/${made.id}`, late)).path).toBe("startsOn");
    const asked = { ...mockDb.revaluationRequests[0]!, id: "rev-x", examPaperId: row.id };
    mockDb.revaluationRequests.push(asked);
    expect((await send("DELETE", `/exam-papers/${row.id}`)).path).toBe("revaluation");
    mockDb.revaluationRequests.pop();
    expect((await send("DELETE", `/exam-papers/${row.id}`)).status).toBe(200);
    expect((await send("POST", `/exams/${made.id}/status`, { status: "scheduled" })).path).toBe(
      "papers",
    );
    expect((await send("POST", "/exams", {}, USER.lsArjun)).status).toBe(403);
  });

  it("counts extra time, then makes the exam final, issues tickets and prints", async () => {
    const { exam, paper, second } = setting();
    const { id } = (await send("POST", "/exams", exam)).data;
    const one = (await send("POST", `/exams/${id}/papers`, paper)).data;
    const two = (await send("POST", `/exams/${id}/papers`, second)).data;
    const check = async () => (await send("GET", `/exams/${id}/check`)).data.papers;
    const seat = (paperId: string) => send("POST", `/exam-papers/${paperId}/seat-plan`, {});
    expect((await check())[0]).toEqual({ examPaperId: one.id, lateEnd: null, problems: ["seats"] });
    await seat(one.id);
    await seat(two.id);
    expect((await check())[0].problems).toEqual([]);
    const roster = paperRoster(one);
    giveExtraTime(roster[0]!);
    expect((await check())[0]).toEqual({
      examPaperId: one.id,
      lateEnd: "11:30",
      problems: ["roomClash", "learnerClash"],
    });
    const move = (status: string) => send("POST", `/exams/${id}/status`, { status });
    expect((await move("scheduled")).path).toBe("papers");
    const later = { ...second, start: "11:30", end: "12:30" };
    await send("PUT", `/exam-papers/${two.id}`, later);
    expect((await check())[1].problems).toEqual(["seats"]);
    await seat(two.id);
    expect((await move("scheduled")).status).toBe(200);
    expect((await send("PUT", `/exam-papers/${two.id}`, later)).path).toBe("status");

    const issue = async () => (await send("POST", `/exams/${id}/hall-tickets`, {})).data.issued;
    expect(await issue()).toBe(roster.length);
    expect(await issue()).toBe(0);
    const ticket = mockDb.hallTickets.find((row) => row.examId === id)!;
    await send("PUT", `/hall-tickets/${ticket.id}`, { revoked: true });
    const print = { kind: "tickets", output: "print", examId: id, examPaperId: null };
    const tickets = (await send("POST", "/exam-prints", print)).data;
    expect(tickets.rows).toHaveLength(roster.length - 1);
    expect(tickets.rows[0].seats).toHaveLength(2);
    const sheet = await send("POST", "/exam-prints", {
      ...print,
      kind: "attendance",
      examPaperId: one.id,
    });
    expect(sheet.data.rows).toHaveLength(roster.length);
    expect((await send("POST", "/exam-prints", { ...print, examPaperId: one.id })).status).toBe(
      400,
    );
  });
});
