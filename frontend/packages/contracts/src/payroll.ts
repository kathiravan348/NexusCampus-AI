import { z } from "zod";
import {
  CountryCodeSchema,
  CurrencyCodeSchema,
  IdSchema,
  IsoDateSchema,
  MinorUnitsSchema,
  NameSchema,
  UtcDateTimeSchema,
} from "./common";

const ComponentCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]{1,31}$/);
const PayrollAmountSchema = MinorUnitsSchema.min(0);
const DayCountSchema = z
  .number()
  .min(0)
  .max(31)
  .refine((days) => Number.isInteger(days * 2), { message: "Must use half-day increments" });

const SalaryPercentSchema = z
  .number()
  .min(0)
  .max(100)
  .refine((percent) => Number(percent.toFixed(2)) === percent, {
    message: "Must have at most two decimal places",
  });

const timestamps = {
  createdAt: UtcDateTimeSchema,
  updatedAt: UtcDateTimeSchema,
};

function sortableInstant(value: string) {
  // UTC timestamps can omit seconds or include fractions finer than milliseconds.
  const [time = "", fraction = ""] = value.slice(0, -1).split(".");
  return `${time.padEnd(19, ":00")}.${fraction.replace(/0+$/, "")}`;
}

function timestampsInOrder({ createdAt, updatedAt }: { createdAt: string; updatedAt: string }) {
  return sortableInstant(updatedAt) >= sortableInstant(createdAt);
}

const timestampIssue = {
  message: "updatedAt is before createdAt",
  path: ["updatedAt"],
};

export const PayComponentSchema = z.strictObject({
  code: ComponentCodeSchema,
  name: NameSchema,
  kind: z.enum(["earning", "deduction", "employer_cost"]),
  basis: z.enum(["fixed", "percent_of_basic", "rule_pack"]),
  taxable: z.boolean(),
});
export type PayComponent = z.infer<typeof PayComponentSchema>;

/** Versioned country rules. The server prevents edits once a pack has been used. */
export const PayrollRulePackSchema = z
  .strictObject({
    id: IdSchema,
    countryCode: CountryCodeSchema,
    version: z.int().min(1),
    effectiveFrom: IsoDateSchema,
    effectiveTo: IsoDateSchema.nullable(),
    source: z.string().trim().min(1).max(500),
    /** Demo packs stay labelled until the Owner confirms the figures. */
    demo: z.boolean(),
    components: z.array(PayComponentSchema).min(1).max(50),
    createdAt: UtcDateTimeSchema,
  })
  .refine((pack) => pack.effectiveTo === null || pack.effectiveTo > pack.effectiveFrom, {
    message: "effectiveTo must be after effectiveFrom",
    path: ["effectiveTo"],
  })
  .refine(
    ({ components }) => new Set(components.map(({ code }) => code)).size === components.length,
    {
      message: "Component codes must be unique",
      path: ["components"],
    },
  );
export type PayrollRulePack = z.infer<typeof PayrollRulePackSchema>;

const SalaryLineSchema = z
  .strictObject({
    componentCode: ComponentCodeSchema,
    amount: PayrollAmountSchema.optional(),
    percent: SalaryPercentSchema.optional(),
  })
  .refine((line) => (line.amount === undefined) !== (line.percent === undefined), {
    message: "Set exactly one of amount and percent",
  });

/** Visible only to the staff member and payroll roles (D140 rule 3). */
export const SalaryStructureSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    staffEmploymentId: IdSchema,
    rulePackId: IdSchema,
    currency: CurrencyCodeSchema,
    effectiveFrom: IsoDateSchema,
    lines: z.array(SalaryLineSchema).min(1).max(50),
    ...timestamps,
  })
  .refine(
    ({ lines }) => new Set(lines.map(({ componentCode }) => componentCode)).size === lines.length,
    {
      message: "Salary line component codes must be unique",
      path: ["lines"],
    },
  )
  .refine(timestampsInOrder, timestampIssue);
export type SalaryStructure = z.infer<typeof SalaryStructureSchema>;

const PayRunStatusSchema = z.enum(["draft", "calculated", "approved", "paid", "cancelled"]);

function requiresApproval(status: z.infer<typeof PayRunStatusSchema>) {
  return status === "approved" || status === "paid";
}

export const PayRunSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    periodStart: IsoDateSchema,
    periodEnd: IsoDateSchema,
    payDate: IsoDateSchema,
    currency: CurrencyCodeSchema,
    status: PayRunStatusSchema,
    staffCount: z.int().min(0),
    grossTotal: PayrollAmountSchema,
    deductionTotal: PayrollAmountSchema,
    netTotal: PayrollAmountSchema,
    approvedByStaffProfileId: IdSchema.nullable(),
    approvedAt: UtcDateTimeSchema.nullable(),
    ...timestamps,
  })
  .refine(
    (run) =>
      run.periodEnd >= run.periodStart && run.periodEnd.slice(0, 7) === run.periodStart.slice(0, 7),
    {
      message: "periodEnd must be on or after periodStart in the same calendar month",
      path: ["periodEnd"],
    },
  )
  .refine((run) => run.payDate >= run.periodEnd, {
    message: "payDate is before periodEnd",
    path: ["payDate"],
  })
  .refine((run) => run.netTotal === run.grossTotal - run.deductionTotal, {
    message: "netTotal must equal grossTotal minus deductionTotal",
    path: ["netTotal"],
  })
  .refine((run) => (run.approvedByStaffProfileId !== null) === requiresApproval(run.status), {
    message: "approvedByStaffProfileId is set iff status is approved or paid",
    path: ["approvedByStaffProfileId"],
  })
  .refine((run) => (run.approvedAt !== null) === requiresApproval(run.status), {
    message: "approvedAt is set iff status is approved or paid",
    path: ["approvedAt"],
  })
  .refine(timestampsInOrder, timestampIssue);
export type PayRun = z.infer<typeof PayRunSchema>;

const PayslipLineSchema = z.strictObject({
  componentCode: ComponentCodeSchema,
  kind: z.enum(["earning", "deduction"]),
  amount: PayrollAmountSchema,
});

/** Visible only to the staff member and payroll roles. Never logged (V-2, D140 rule 3). */
export const PayslipSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    payRunId: IdSchema,
    staffEmploymentId: IdSchema,
    currency: CurrencyCodeSchema,
    lines: z.array(PayslipLineSchema).min(1).max(60),
    gross: PayrollAmountSchema,
    deductions: PayrollAmountSchema,
    net: PayrollAmountSchema,
    paidDays: DayCountSchema,
    lossOfPayDays: DayCountSchema,
    bankAccountLast4: z
      .string()
      .regex(/^\d{4}$/)
      .nullable(),
    /** Opaque D126 file id. */
    file: IdSchema.regex(/^[^:/\\\s]+$/).nullable(),
    publishedAt: UtcDateTimeSchema.nullable(),
    createdAt: UtcDateTimeSchema,
  })
  .superRefine((slip, ctx) => {
    let earnings = 0;
    let deductions = 0;
    for (const line of slip.lines) {
      if (line.kind === "earning") {
        earnings += line.amount;
      } else {
        deductions += line.amount;
      }
    }
    if (slip.gross !== earnings) {
      ctx.addIssue({ code: "custom", message: "gross must equal total earnings", path: ["gross"] });
    }
    if (slip.deductions !== deductions) {
      ctx.addIssue({
        code: "custom",
        message: "deductions must equal total deductions",
        path: ["deductions"],
      });
    }
    if (slip.net !== slip.gross - slip.deductions) {
      ctx.addIssue({
        code: "custom",
        message: "net must equal gross minus deductions",
        path: ["net"],
      });
    }
  });
export type Payslip = z.infer<typeof PayslipSchema>;
