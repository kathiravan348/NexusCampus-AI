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

export const MY_NUMBERS_MAX = 8;
const chosen = z
  .array(HomeFigureCodeSchema)
  .max(MY_NUMBERS_MAX)
  .refine((codes) => new Set(codes).size === codes.length, "codes must be unique");

/** What a person saves for their own home (NEX-864, D344). */
export const MyNumbersInputSchema = z
  .strictObject({ codes: chosen, weekly: z.boolean() })
  .refine(({ codes, weekly }) => !weekly || codes.length > 0, {
    message: "a weekly summary needs a figure",
    path: ["weekly"],
  });
export type MyNumbersInput = z.infer<typeof MyNumbersInputSchema>;

/** The person's own numbers: what they may choose, what they chose, and the last weekly summary. */
export const MyNumbersSchema = z.strictObject({
  codes: chosen,
  weekly: z.boolean(),
  choices: z
    .array(z.strictObject({ code: HomeFigureCodeSchema, moduleId: ModuleIdSchema }))
    .max(100),
  figures: z.array(HomeFigureSchema).max(MY_NUMBERS_MAX),
  /** `previous` of these figures is the Monday before. */
  week: z
    .strictObject({
      startsOn: IsoDateSchema,
      figures: z.array(HomeFigureSchema).min(1).max(MY_NUMBERS_MAX),
    })
    .nullable(),
  generatedAt: UtcDateTimeSchema,
});
export type MyNumbers = z.infer<typeof MyNumbersSchema>;
