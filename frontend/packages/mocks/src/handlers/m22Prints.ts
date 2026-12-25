import { ReportCardPrintInputSchema, ReportCardPrintSchema } from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb as db } from "../db";
import { familyLearnerIds } from "./m18";
import { clash } from "./m18Setup";
import { cardsAt } from "./m22Cards";
import { found } from "./route";
import { appendAudit, json, readBody, writeRoute } from "./write";

const READ = "m22.reports.read";

/** `POST /report-card-prints` (NEX-813), as `m22/prints.py`: a family gets its own published cards only. */
export const m22PrintHandler = writeRoute(
  "post",
  "/report-card-prints",
  { module: "M22", permission: null },
  async ({ viewer, request }) => {
    const { cardIds, learnerId, output } = await readBody(request, ReportCardPrintInputSchema);
    const family = viewer.permissions.has(READ) ? null : familyLearnerIds(viewer);
    const transcript = cardIds === null;
    const rows = ofTenant(db.reportCards, viewer.tenantId).filter(
      (row) =>
        (transcript
          ? row.learnerId === learnerId && row.status === "published"
          : cardIds.includes(row.id)) &&
        (family === null || (family.has(row.learnerId) && row.status === "published")),
    );
    if (rows.length === 0 || (cardIds && rows.length !== new Set(cardIds).size)) {
      throw new ApiFailure("not_found");
    }
    const rights = family === null ? [READ, "m13.learner.read"] : [];
    const cards = cardsAt(viewer, cardIds ?? rows.map((row) => row.id), ...rights);
    if (cards.some((row) => row.status !== "approved" && row.status !== "published")) {
      clash("cardIds", "Only approved and published report cards");
    }
    const papers = cards.map((card) => {
      const year = found(db.calendars.find((row) => row.id === card.academicYearId));
      const period = year.periods.find((row) => row.id === card.periodId);
      const learner = found(db.learners.find((row) => row.id === card.learnerId));
      const person = found(db.people.find((row) => row.id === learner.personId));
      return {
        // The whole year comes after its terms.
        order: `${year.startsOn} ${period?.startsOn ?? year.endsOn}`,
        paper: {
          id: card.id,
          learnerName: person.preferredName ?? person.legalName,
          learnerNumber: learner.learnerNumber,
          className: db.classGroups.find((row) => row.id === card.classGroupId)?.name ?? null,
          academicYear: year.academicYear,
          periodName: period?.name ?? null,
          status: card.status,
          publishedAt: card.publishedAt,
          lines: card.lines.map((line) => ({
            subjectName:
              db.subjects.find((row) => row.id === line.subjectId)?.name ?? line.subjectId,
            grade: line.grade,
            marksPercent: line.marksPercent,
            remark: transcript ? null : line.remark,
          })),
          overallRemark: transcript ? null : card.overallRemark,
        },
      };
    });
    if (transcript) papers.sort((a, b) => a.order.localeCompare(b.order));
    const done = output === "print" ? "printed" : "exported";
    for (const targetId of transcript ? [learnerId!] : cards.map((card) => card.id)) {
      await appendAudit(viewer, {
        module: "M22",
        action: `m22.${transcript ? "transcript" : "reportCard"}.${done}`,
        targetType: transcript ? "learner" : "reportCard",
        targetId,
        fields: transcript ? ["reportCards"] : ["lines", "remark", "overallRemark"],
      });
    }
    return json(ReportCardPrintSchema.parse({ cards: papers.map(({ paper }) => paper) }));
  },
);
