import { mockDb } from "../db";
import { FEES_MONTH, FEES_MONTHS, FEES_OVERDUE, FEES_READ, received } from "./figures-leader";
import { daysBefore, figure, rows, type Ctx, type Found, type Home } from "./figures-parts";
import { learnersAt } from "./places";

/** The backend's `m28/home_office.py`: the home of people who manage fees. */
const AHEAD_DAYS = 7;

const feesToday = (ctx: Ctx, right: string): Found => ({
  value: received(ctx, right, ctx.today, ctx.today),
});

function feesWeek(ctx: Ctx, right: string): Found {
  const reach = learnersAt(ctx.viewer, right);
  const last = daysBefore(ctx.today, -AHEAD_DAYS);
  const value = rows(ctx, mockDb.feeInvoices)
    .filter((row) => row.status === "issued" || row.status === "part_paid")
    .filter((row) => row.currency === ctx.currency && reach.has(row.learnerId))
    .filter((row) => row.dueOn >= ctx.today && row.dueOn <= last)
    .reduce((sum, row) => sum + row.total - row.paid, 0);
  return { value };
}

export const FEES_TODAY = figure("feesToday", "M18", FEES_READ, "minor_units", "/fees", feesToday);
export const FEES_WEEK = figure("feesWeek", "M18", FEES_READ, "minor_units", "/fees", feesWeek);

export const ACCOUNTS: Home = {
  home: "accounts",
  fits: (ctx) => !ctx.leader && ctx.viewer.permissions.has("m18.fees.manage"),
  figures: [FEES_TODAY, FEES_MONTH, FEES_OVERDUE, FEES_WEEK],
  series: [FEES_MONTHS],
};
