import { z } from "zod";
import { IdSchema, IsoDateSchema, NameSchema, UtcDateTimeSchema } from "./common";
import { TimeOfDaySchema } from "./notification";

const timestamps = { createdAt: UtcDateTimeSchema, updatedAt: UtcDateTimeSchema };
const validTimestampOrder = ({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) =>
  Date.parse(updatedAt) >= Date.parse(createdAt);
const timestampOrderIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

export const ExamStatusSchema = z.enum([
  "planned",
  "scheduled",
  "running",
  "results_pending",
  "published",
]);
export type ExamStatus = z.infer<typeof ExamStatusSchema>;

export const ExamSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    academicYearId: IdSchema,
    name: NameSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
    status: ExamStatusSchema,
    ...timestamps,
  })
  .refine((exam) => exam.endsOn >= exam.startsOn, {
    message: "endsOn is before startsOn",
    path: ["endsOn"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type Exam = z.infer<typeof ExamSchema>;

export const ExamPaperSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    examId: IdSchema,
    subjectOfferingId: IdSchema,
    date: IsoDateSchema,
    start: TimeOfDaySchema,
    end: TimeOfDaySchema,
    roomIds: z.array(IdSchema).max(20),
    maxMarks: z.number().min(1).max(1000).multipleOf(0.5),
  })
  .refine((paper) => paper.end > paper.start, {
    message: "end must be after start",
    path: ["end"],
  })
  .refine((paper) => new Set(paper.roomIds).size === paper.roomIds.length, {
    message: "roomIds has duplicates",
    path: ["roomIds"],
  });
export type ExamPaper = z.infer<typeof ExamPaperSchema>;

export const SeatAssignmentSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  examPaperId: IdSchema,
  learnerId: IdSchema,
  roomId: IdSchema,
  seatLabel: z.string().trim().min(1).max(10),
});
export type SeatAssignment = z.infer<typeof SeatAssignmentSchema>;

export const HallTicketSchema = z.strictObject({
  id: IdSchema,
  tenantId: IdSchema,
  examId: IdSchema,
  learnerId: IdSchema,
  ticketNumber: z.string().trim().min(1).max(40),
  issuedAt: UtcDateTimeSchema,
  revoked: z.boolean(),
});
export type HallTicket = z.infer<typeof HallTicketSchema>;

export const RevaluationRequestStatusSchema = z.enum([
  "requested",
  "in_review",
  "changed",
  "unchanged",
  "rejected",
]);
export type RevaluationRequestStatus = z.infer<typeof RevaluationRequestStatusSchema>;

const ExamMarksSchema = z.number().min(0).multipleOf(0.5);

export const RevaluationRequestSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    examPaperId: IdSchema,
    learnerId: IdSchema,
    /** Personal data (V-7); keep out of logs. */
    reason: z.string().max(300),
    status: RevaluationRequestStatusSchema,
    oldMarks: ExamMarksSchema,
    newMarks: ExamMarksSchema.nullable(),
    ...timestamps,
  })
  .refine((request) => (request.status === "changed") === (request.newMarks !== null), {
    message: "newMarks is set exactly when status is changed",
    path: ["newMarks"],
  })
  .refine(validTimestampOrder, timestampOrderIssue);
export type RevaluationRequest = z.infer<typeof RevaluationRequestSchema>;

/* Exam setup (NEX-812). */

export const ExamInputSchema = z
  .strictObject({
    institutionId: IdSchema,
    academicYearId: IdSchema,
    name: NameSchema,
    startsOn: IsoDateSchema,
    endsOn: IsoDateSchema,
  })
  .refine((exam) => exam.endsOn >= exam.startsOn, {
    message: "endsOn is before startsOn",
    path: ["endsOn"],
  });
export type ExamInput = z.infer<typeof ExamInputSchema>;

export const ExamStatusInputSchema = z.strictObject({ status: ExamStatusSchema });

export const ExamPaperInputSchema = z
  .strictObject({
    subjectOfferingId: IdSchema,
    date: IsoDateSchema,
    start: TimeOfDaySchema,
    end: TimeOfDaySchema,
    roomIds: z.array(IdSchema).max(20),
    maxMarks: z.number().min(1).max(1000).multipleOf(0.5),
  })
  .refine((paper) => paper.end > paper.start, {
    message: "end must be after start",
    path: ["end"],
  })
  .refine((paper) => new Set(paper.roomIds).size === paper.roomIds.length, {
    message: "roomIds has duplicates",
    path: ["roomIds"],
  });
export type ExamPaperInput = z.infer<typeof ExamPaperInputSchema>;

/** `rooms`: none or not active; `seats`: not one for each learner; clashes count approved extra time. */
export const ExamProblemSchema = z.enum(["rooms", "seats", "roomClash", "learnerClash"]);
export type ExamProblem = z.infer<typeof ExamProblemSchema>;

export const ExamCheckSchema = z.strictObject({
  papers: z.array(
    z.strictObject({
      examPaperId: IdSchema,
      /** Rooms and invigilators are needed until then; null without extra time. Never says whose (V-7). */
      lateEnd: TimeOfDaySchema.nullable(),
      problems: z.array(ExamProblemSchema),
    }),
  ),
});
export type ExamCheck = z.infer<typeof ExamCheckSchema>;

export const TicketsIssuedSchema = z.strictObject({ issued: z.int().nonnegative() });
export const HallTicketInputSchema = z.strictObject({ revoked: z.boolean() });

export const ExamPrintInputSchema = z
  .strictObject({
    kind: z.enum(["tickets", "seating", "attendance"]),
    output: z.enum(["print", "xlsx"]),
    examId: IdSchema,
    /** Set iff `kind` is not `tickets`. */
    examPaperId: IdSchema.nullable(),
  })
  .refine((input) => (input.examPaperId === null) === (input.kind === "tickets"), {
    message: "examPaperId belongs to a seating chart or an attendance sheet",
    path: ["examPaperId"],
  });
export type ExamPrintInput = z.infer<typeof ExamPrintInputSchema>;

/** Names, valid ticket numbers and seats. Not kept on the device. */
export const ExamPrintSchema = z.strictObject({
  examName: z.string(),
  papers: z.array(
    z.strictObject({
      id: IdSchema,
      subjectName: z.string(),
      className: z.string(),
      date: IsoDateSchema,
      start: TimeOfDaySchema,
      end: TimeOfDaySchema,
    }),
  ),
  rows: z.array(
    z.strictObject({
      learnerId: IdSchema,
      name: z.string(),
      learnerNumber: z.string(),
      /** Null without a valid ticket. */
      ticketNumber: z.string().nullable(),
      seats: z.array(
        z.strictObject({
          examPaperId: IdSchema,
          roomName: z.string().nullable(),
          seatLabel: z.string().nullable(),
        }),
      ),
    }),
  ),
});
export type ExamPrint = z.infer<typeof ExamPrintSchema>;
