import { ExamPrintInputSchema, ExamPrintSchema } from "@nexus/contracts";
import { ofTenant } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { activeStaffId } from "./m18Setup";
import { paperRoster } from "./m21Check";
import { found } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

const READ = "m21.exams.read";

/** `POST /exam-prints` (NEX-812), as `m21/prints.py`: only classes the viewer may see. */
export const m21PrintHandler = writeRoute(
  "post",
  "/exam-prints",
  { module: "M21", permission: READ },
  async ({ viewer, request }) => {
    const input = await readBody(request, ExamPrintInputSchema);
    activeStaffId(viewer);
    const { tenantId } = viewer;
    const exam = found(ofTenant(db.exams, tenantId).find((row) => row.id === input.examId));
    const papers = ofTenant(db.examPapers, tenantId)
      .filter(
        (row) =>
          row.examId === exam.id && (input.examPaperId === null || row.id === input.examPaperId),
      )
      .flatMap((paper) => {
        const offering = found(
          db.subjectOfferings.find((row) => row.id === paper.subjectOfferingId),
        );
        const group = found(db.classGroups.find((row) => row.id === offering.classGroupId));
        const allowed = [READ, "m13.learner.read"].every((right) =>
          allowedAt(viewer, right, group.institutionId, group.campusId),
        );
        const subject = found(db.subjects.find((row) => row.id === offering.subjectId));
        return allowed ? [{ paper, subjectName: subject.name, className: group.name }] : [];
      })
      .sort((a, b) => (a.paper.date + a.paper.start).localeCompare(b.paper.date + b.paper.start));
    found(papers[0]);
    const seatOf = (paperId: string, learnerId: string) =>
      db.seatAssignments.find((row) => row.examPaperId === paperId && row.learnerId === learnerId);
    const tickets = new Map(
      ofTenant(db.hallTickets, tenantId)
        .filter((row) => row.examId === exam.id && !row.revoked)
        .sort((a, b) => a.ticketNumber.localeCompare(b.ticketNumber))
        .map((row) => [row.learnerId, row.ticketNumber]),
    );
    const sits: [string, string[]][] =
      input.examPaperId === null
        ? [...tickets.keys()]
            .map((learnerId): [string, string[]] => [
              learnerId,
              papers
                .filter(({ paper }) => paperRoster(paper).includes(learnerId))
                .map(({ paper }) => paper.id),
            ])
            .filter(([, paperIds]) => paperIds.length > 0)
        : db.seatAssignments
            .filter((row) => row.examPaperId === input.examPaperId)
            .map((row) => [row.learnerId, [row.examPaperId]]);
    const rows = sits.map(([learnerId, paperIds]) => {
      const learner = found(ofTenant(db.learners, tenantId).find((row) => row.id === learnerId));
      const person = found(db.people.find((row) => row.id === learner.personId));
      return {
        learnerId,
        name: person.preferredName ?? person.legalName,
        learnerNumber: learner.learnerNumber,
        ticketNumber: tickets.get(learnerId) ?? null,
        seats: paperIds.map((examPaperId) => {
          const seat = seatOf(examPaperId, learnerId);
          const room = db.rooms.find((row) => row.id === seat?.roomId);
          return { examPaperId, roomName: room?.name ?? null, seatLabel: seat?.seatLabel ?? null };
        }),
      };
    });
    await appendAudit(viewer, {
      module: "M21",
      action: "m21.examPrint." + (input.output === "print" ? "printed" : "exported"),
      targetType: "exam",
      targetId: exam.id,
      fields: ["kind", ...(input.examPaperId ? ["examPaperId"] : [])],
    });
    return json(
      ExamPrintSchema.parse({
        examName: exam.name,
        papers: papers.map(({ paper: { id, date, start, end }, subjectName, className }) => ({
          id,
          subjectName,
          className,
          date,
          start,
          end,
        })),
        rows,
      }),
    );
  },
);
