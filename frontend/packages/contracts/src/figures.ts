import { z } from "zod";
import { CurrencyCodeSchema, IsoDateSchema, ModuleIdSchema, UtcDateTimeSchema } from "./common";
import { HomeCardSchema, KpiUnitSchema } from "./homes";

/** Blocks of first figures, one for each kind of work (NEX-853, D342). */
export const FiguresHomeSchema = z.enum(["leader", "teacher", "accounts", "transport", "gate"]);
export type FiguresHome = z.infer<typeof FiguresHomeSchema>;

export const HomeFigureCodeSchema = z.enum([
  "attendance",
  "feesMonth",
  "feesOverdue",
  "applications",
  "lessonsToday",
  "ownAttendance",
  "toMark",
  "assessmentsWeek",
  "feesToday",
  "feesWeek",
  "tripsToday",
  "tripsRunning",
  "tripsDelayed",
  "tripsNoTaker",
  "visitorsInside",
  "visitorsExpected",
  "visitorsLate",
  "childrenCollected",
  "childAttendance",
  "feesOpen",
  "enquiriesOpen",
  "offersOpen",
  "learnersEnrolled",
  "learnersNew",
  "learnersNoClass",
  "registersOpen",
  "assessmentsDue",
  "marksWaiting",
  "papersSoon",
  "papersNoSeats",
  "coursesPublished",
  "coursesDraft",
  "discussionsWeek",
  "homeworkOpen",
  "homeworkDue",
  "homeworkToMark",
  "testsOpen",
  "testsSoon",
  "testsToMark",
  "loansOut",
  "loansOverdue",
  "holdsReady",
  "diaryToday",
  "summariesDraft",
  "staffActive",
  "positionsOpen",
  "joiningTasks",
  "contractsEnding",
  "payRunsOpen",
  "payRunsToPay",
  "leaveToDecide",
  "staffOnLeave",
  "staffAbsent",
  "stockLow",
  "stockOut",
  "assetsRepair",
  "requestsToDecide",
  "ordersWaiting",
  "invoicesToCheck",
  "invoicesToPay",
  "ticketsOpen",
  "ticketsLate",
  "ticketsNoOwner",
  "bedsInUse",
  "bedsFree",
  "outPassesToDecide",
  "boardersLate",
  "mealsOrdered",
  "canteenSales",
  "mealPlansActive",
  "shopToPrepare",
  "shopToCollect",
  "shopSales",
  "eventsSoon",
  "eventsDraft",
  "eventRegistrations",
  "outingsNow",
  "outingsSoon",
  "consentsOpen",
]);
export type HomeFigureCode = z.infer<typeof HomeFigureCodeSchema>;

export const FigureSeriesCodeSchema = z.enum(["attendanceDays", "feesMonths", "ownAttendanceDays"]);
export type FigureSeriesCode = z.infer<typeof FigureSeriesCodeSchema>;

const money = {
  check: (row: { currency: string | null; unit: string }) =>
    (row.currency !== null) === (row.unit === "minor_units"),
  error: { message: "currency must be set iff unit is minor_units", path: ["currency"] },
};

/** One figure: a sum or a share, never a person or a record id (G-6). */
export const HomeFigureSchema = z
  .strictObject({
    code: HomeFigureCodeSchema,
    moduleId: ModuleIdSchema,
    value: z.number(),
    unit: KpiUnitSchema,
    currency: CurrencyCodeSchema.nullable(),
    /** The same figure for the period before; null when there is none. */
    previous: z.number().nullable(),
    /** The day it is about, when that is not simply now. */
    on: IsoDateSchema.nullable(),
    /** Registers of that day that are not handed in yet. */
    missing: z.int().min(0),
    href: HomeCardSchema.shape.href,
  })
  .refine(money.check, money.error);
export type HomeFigure = z.infer<typeof HomeFigureSchema>;

/** One figure over time, oldest first. */
export const FigureSeriesSchema = z
  .strictObject({
    code: FigureSeriesCodeSchema,
    moduleId: ModuleIdSchema,
    unit: KpiUnitSchema,
    currency: CurrencyCodeSchema.nullable(),
    points: z
      .array(z.strictObject({ on: IsoDateSchema, value: z.number() }))
      .min(1)
      .max(31),
  })
  .refine(money.check, money.error);
export type FigureSeries = z.infer<typeof FigureSeriesSchema>;

export const HomeFiguresSchema = z.strictObject({
  homes: z
    .array(
      z.strictObject({
        home: FiguresHomeSchema,
        figures: z.array(HomeFigureSchema).min(1).max(8),
        series: z.array(FigureSeriesSchema).max(4),
      }),
    )
    .max(8),
  generatedAt: UtcDateTimeSchema,
});
export type HomeFigures = z.infer<typeof HomeFiguresSchema>;

/** The dashboard of one module (NEX-860, D343); empty when the person has none there. */
export const ModuleFiguresSchema = z.strictObject({
  moduleId: ModuleIdSchema,
  figures: z.array(HomeFigureSchema).max(8),
  series: z.array(FigureSeriesSchema).max(4),
  generatedAt: UtcDateTimeSchema,
});
export type ModuleFigures = z.infer<typeof ModuleFiguresSchema>;
