import type { ReportCell } from "@nexus/contracts";
import { TENANT } from "./ids";

export type BiRow = Readonly<Record<string, ReportCell>>;

/** Made-up rows behind the report data sources (NEX-775). The same for every tenant except the currency. */
const DAYS = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
const CLASSES = ["Class A", "Class B"];

export function biRows(tenantId: string, datasetCode: string): readonly BiRow[] {
  const currency = tenantId === TENANT.riverside ? "GBP" : "INR";
  switch (datasetCode) {
    case "attendance_daily":
      return DAYS.flatMap((date, day) =>
        CLASSES.flatMap((classGroup, index) =>
          [1, 2, 3].map((learner) => ({
            date,
            classGroup,
            learnerDisplayName: `Demo learner ${index * 3 + learner}`,
            attendedCount: (day + index + learner) % 4 === 0 ? 0 : 1,
            learnerCount: 1,
          })),
        ),
      );
    case "fee_collections":
      return DAYS.flatMap((date, day) =>
        ["Transport", "Tuition"].map((feeHead, index) => ({
          date,
          feeHead,
          currency,
          collectedMinor: (index + 1) * 12_550 + day * 1_000,
          feesOutstandingMinor: 99_999,
        })),
      );
    case "enrolment_summary":
      return CLASSES.map((classGroup, index) => ({
        academicYear: "2026-27",
        classGroup,
        learnerCount: 24 + index,
        capacity: 30,
      }));
    case "staff_attendance":
      return DAYS.map((date, day) => ({
        date,
        department: "Teaching",
        attendedCount: 11 + (day % 2),
        staffCount: 12,
      }));
    case "assessment_marks":
      return CLASSES.flatMap((classGroup, index) =>
        ["English", "Mathematics"].flatMap((subject, at) =>
          [58, 71, null].map((mark, learner) => ({
            date: DAYS[at]!,
            classGroup,
            subject,
            markedCount: mark === null ? 0 : 1,
            missedCount: mark === null ? 1 : 0,
            markPercent: mark === null ? null : mark + index * 5 + at * 3 + learner,
          })),
        ),
      );
    case "exam_seats":
      return CLASSES.flatMap((classGroup) =>
        ["English", "Mathematics"].map((subject, at) => ({
          date: DAYS[at]!,
          exam: "Term exam",
          classGroup,
          subject,
          seatCount: 1,
        })),
      );
    case "admissions":
      return DAYS.flatMap((date, day) =>
        ["Junior", "Senior"].map((program, index) => ({
          date,
          program,
          applicationCount: 1,
          offeredCount: (day + index) % 2,
          enrolledCount: day === 0 && index === 1 ? 1 : 0,
          rejectedCount: day === 1 && index === 1 ? 1 : 0,
          withdrawnCount: day === 2 && index === 0 ? 1 : 0,
        })),
      );
    case "transport_trips":
      return DAYS.flatMap((date, day) =>
        ["North route", "South route"].map((route, index) => ({
          date,
          route,
          tripCount: 1,
          completedCount: day === 4 ? 0 : 1,
          cancelledCount: day === 4 ? 1 : 0,
          lateCount: day === 1 + index ? 1 : 0,
          delayMinutes: day === 1 + index ? 12 : 0,
        })),
      );
    case "library_loans":
      return DAYS.map((date, day) => ({
        date,
        campus: "Main campus",
        loanCount: 1,
        returnedCount: day < 2 ? 1 : 0,
        overdueCount: day === 2 ? 1 : 0,
      }));
    default:
      return [];
  }
}
