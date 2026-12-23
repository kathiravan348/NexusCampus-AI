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
    default:
      return [];
  }
}
