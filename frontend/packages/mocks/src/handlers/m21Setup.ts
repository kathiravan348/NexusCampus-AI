import {
  ExamCheckSchema,
  ExamInputSchema,
  ExamPaperInputSchema,
  ExamPaperSchema,
  ExamSchema,
  ExamStatusInputSchema,
  HallTicketInputSchema,
  HallTicketSchema,
  TicketsIssuedSchema,
  type Exam,
  type ExamInput,
  type ExamPaper,
  type ExamPaperInput,
  type ExamStatus,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid, upsert } from "./m15Writes";
import { activeStaffId, clash } from "./m18Setup";
import { checkExam, paperRoster } from "./m21Check";
import { found, get } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

/* Exams, papers, steps and hall tickets (NEX-812): the order and errors of `m21/setup.py`. */

const MANAGE = { module: "M21", permission: "m21.exams.manage" } as const;
const STEPS: Record<ExamStatus, readonly ExamStatus[]> = {
  planned: ["scheduled"],
  scheduled: ["planned", "running"],
  running: ["scheduled", "results_pending"],
  results_pending: ["running", "published"],
  published: ["results_pending"],
};

function examOf(viewer: Viewer, id: string | undefined): Exam {
  const exam = found(ofTenant(mockDb.exams, viewer.tenantId).find((row) => row.id === id));
  if (!allowedAt(viewer, MANAGE.permission, exam.institutionId, null)) {
    throw new ApiFailure("not_found");
  }
  return exam;
}

function planned(exam: Exam) {
  if (exam.status !== "planned") clash("status", "The exam is not planned any more");
}

const audited = (
  viewer: Viewer,
  action: string,
  targetType: string,
  targetId: string,
  fields: string[],
) => appendAudit(viewer, { module: "M21", action: `m21.${action}`, targetType, targetId, fields });

function saveExam(viewer: Viewer, input: ExamInput, id: string | null): Exam {
  activeStaffId(viewer);
  const old = id === null ? null : examOf(viewer, id);
  if (!old && !allowedAt(viewer, MANAGE.permission, input.institutionId, null)) {
    invalid("institutionId", "Institution does not belong to your place");
  }
  if (old && old.institutionId !== input.institutionId) {
    invalid("institutionId", "It stays in its institution");
  }
  if (old && old.academicYearId !== input.academicYearId) {
    invalid("academicYearId", "It stays in its academic year");
  }
  if (old) planned(old);
  const year = mockDb.calendars.find((row) => row.id === input.academicYearId);
  if (!year || year.institutionId !== input.institutionId) {
    return invalid("academicYearId", "Academic year does not belong to this institution");
  }
  if (input.startsOn < year.startsOn) invalid("startsOn", "Before the academic year");
  if (input.endsOn > year.endsOn) invalid("endsOn", "After the academic year");
  const taken = mockDb.exams.some(
    (row) =>
      row.academicYearId === year.id &&
      row.id !== id &&
      row.name.toLowerCase() === input.name.toLowerCase(),
  );
  if (taken) clash("name", "This name already exists in the academic year");
  const days = mockDb.examPapers.filter((row) => row.examId === id).map((row) => row.date);
  if (days.some((day) => day < input.startsOn)) clash("startsOn", "A paper is earlier");
  if (days.some((day) => day > input.endsOn)) clash("endsOn", "A paper is later");
  const now = new Date().toISOString();
  const row = ExamSchema.parse({
    ...input,
    id: old?.id ?? newId("exm"),
    tenantId: viewer.tenantId,
    status: old?.status ?? "planned",
    createdAt: old?.createdAt ?? now,
    updatedAt: now,
  });
  mockDb.exams = upsert(mockDb.exams, row);
  return row;
}

function paperOf(viewer: Viewer, id: string | undefined) {
  const paper = found(ofTenant(mockDb.examPapers, viewer.tenantId).find((row) => row.id === id));
  activeStaffId(viewer);
  const exam = examOf(viewer, paper.examId);
  planned(exam);
  if (mockDb.revaluationRequests.some((row) => row.examPaperId === paper.id)) {
    clash("revaluation", "The paper has re-evaluation requests");
  }
  return { exam, paper };
}

function unseat(paperId: string) {
  mockDb.seatAssignments = mockDb.seatAssignments.filter((row) => row.examPaperId !== paperId);
}

function savePaper(viewer: Viewer, input: ExamPaperInput, exam: Exam, id: string | null) {
  if (input.date < exam.startsOn || input.date > exam.endsOn) {
    invalid("date", "Not a day of the exam");
  }
  const offering = mockDb.subjectOfferings.find((row) => row.id === input.subjectOfferingId);
  const group = mockDb.classGroups.find((row) => row.id === offering?.classGroupId);
  if (group?.institutionId !== exam.institutionId || group.academicYearId !== exam.academicYearId) {
    invalid("subjectOfferingId", "Choose a subject of a class in this academic year");
  }
  const rooms = mockDb.rooms.filter(
    (row) => row.active && row.institutionId === exam.institutionId,
  );
  if (!input.roomIds.every((roomId) => rooms.some((row) => row.id === roomId))) {
    invalid("roomIds", "Choose active rooms of the institution");
  }
  const taken = mockDb.examPapers.some(
    (row) =>
      row.examId === exam.id && row.id !== id && row.subjectOfferingId === input.subjectOfferingId,
  );
  if (taken) clash("subjectOfferingId", "This subject has a paper in the exam already");
  const row: ExamPaper = ExamPaperSchema.parse({
    ...input,
    id: id ?? newId("exp"),
    tenantId: viewer.tenantId,
    examId: exam.id,
  });
  if (id !== null) unseat(id);
  mockDb.examPapers = upsert(mockDb.examPapers, row);
  return row;
}

function issueTickets(viewer: Viewer, exam: Exam): number {
  if (exam.status !== "scheduled" && exam.status !== "running") {
    clash("status", "Tickets are for scheduled and running exams");
  }
  const own = ofTenant(mockDb.hallTickets, viewer.tenantId);
  const have = new Set(own.filter((row) => row.examId === exam.id).map((row) => row.learnerId));
  const learners = new Set(
    mockDb.examPapers.filter((row) => row.examId === exam.id).flatMap(paperRoster),
  );
  const issuedAt = new Date().toISOString();
  const prefix = `HT-${issuedAt.slice(0, 4)}-`;
  const used = own
    .filter((row) => row.ticketNumber.startsWith(prefix))
    .map((row) => row.ticketNumber.slice(prefix.length))
    .filter((tail) => /^\d+$/.test(tail))
    .map(Number);
  const last = Math.max(0, ...used);
  const rows = [...learners]
    .filter((learnerId) => !have.has(learnerId))
    .sort()
    .map((learnerId, index) =>
      HallTicketSchema.parse({
        id: newId("htk"),
        tenantId: viewer.tenantId,
        examId: exam.id,
        learnerId,
        ticketNumber: prefix + String(last + index + 1).padStart(5, "0"),
        issuedAt,
        revoked: false,
      }),
    );
  mockDb.hallTickets = [...mockDb.hallTickets, ...rows];
  return rows.length;
}

const EXAM_FIELDS = ["name", "startsOn", "endsOn"];

export const m21SetupHandlers = [
  writeRoute("post", "/exams", MANAGE, async ({ viewer, request }) => {
    const row = saveExam(viewer, await readBody(request, ExamInputSchema), null);
    await audited(viewer, "exam.created", "exam", row.id, EXAM_FIELDS);
    return json(row, 201);
  }),
  writeRoute("put", "/exams/:id", MANAGE, async ({ viewer, request, params }) => {
    const row = saveExam(viewer, await readBody(request, ExamInputSchema), params["id"] ?? "");
    await audited(viewer, "exam.updated", "exam", row.id, EXAM_FIELDS);
    return json(row);
  }),
  writeRoute("post", "/exams/:id/status", MANAGE, async ({ viewer, request, params }) => {
    const { status } = await readBody(request, ExamStatusInputSchema);
    activeStaffId(viewer);
    const exam = examOf(viewer, params["id"]);
    if (!STEPS[exam.status].includes(status)) clash("status", "This step is not possible now");
    if (exam.status === "planned") {
      const { papers } = checkExam(exam);
      if (papers.length === 0 || papers.some((row) => row.problems.length > 0)) {
        clash("papers", "The exam is not ready");
      }
    }
    const row = { ...exam, status, updatedAt: new Date().toISOString() };
    mockDb.exams = upsert(mockDb.exams, row);
    await audited(viewer, "exam.moved", "exam", row.id, ["status"]);
    return json(row);
  }),
  get("/exams/:id/check", MANAGE, ({ viewer, params }) =>
    json(ExamCheckSchema.parse(checkExam(examOf(viewer, params["id"])))),
  ),
  writeRoute("post", "/exams/:id/papers", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, ExamPaperInputSchema);
    activeStaffId(viewer);
    const exam = examOf(viewer, params["id"]);
    planned(exam);
    const row = savePaper(viewer, input, exam, null);
    await audited(viewer, "examPaper.created", "examPaper", row.id, Object.keys(input));
    return json(row, 201);
  }),
  writeRoute("put", "/exam-papers/:id", MANAGE, async ({ viewer, request, params }) => {
    const input = await readBody(request, ExamPaperInputSchema);
    const { exam, paper } = paperOf(viewer, params["id"]);
    const row = savePaper(viewer, input, exam, paper.id);
    await audited(viewer, "examPaper.updated", "examPaper", row.id, Object.keys(input));
    return json(row);
  }),
  writeRoute("delete", "/exam-papers/:id", MANAGE, async ({ viewer, params }) => {
    const { paper } = paperOf(viewer, params["id"]);
    unseat(paper.id);
    mockDb.examPapers = mockDb.examPapers.filter((row) => row.id !== paper.id);
    await audited(viewer, "examPaper.removed", "examPaper", paper.id, [
      "examId",
      "subjectOfferingId",
    ]);
    return json(paper);
  }),
  writeRoute("post", "/exams/:id/hall-tickets", MANAGE, async ({ viewer, params }) => {
    activeStaffId(viewer);
    const exam = examOf(viewer, params["id"]);
    const issued = issueTickets(viewer, exam);
    if (issued > 0) await audited(viewer, "hallTickets.issued", "exam", exam.id, ["hallTickets"]);
    return json(TicketsIssuedSchema.parse({ issued }));
  }),
  writeRoute("put", "/hall-tickets/:id", MANAGE, async ({ viewer, request, params }) => {
    const { revoked } = await readBody(request, HallTicketInputSchema);
    const ticket = found(
      ofTenant(mockDb.hallTickets, viewer.tenantId).find((row) => row.id === params["id"]),
    );
    activeStaffId(viewer);
    examOf(viewer, ticket.examId);
    const row = { ...ticket, revoked };
    mockDb.hallTickets = upsert(mockDb.hallTickets, row);
    await audited(
      viewer,
      revoked ? "hallTicket.revoked" : "hallTicket.restored",
      "hallTicket",
      row.id,
      ["revoked"],
    );
    return json(row);
  }),
];
