import { MyNumbersInputSchema, MyNumbersSchema, type HomeFigureCode } from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { daysBefore, type Ctx, type FigureSource } from "./figures-parts";
import { block, contextOf, isStaff, openFigures } from "./figures";
import { get, ok } from "./route";
import { appendAudit, readBody, writeRoute } from "./write";

/** The backend's `m28/numbers.py` (D344). Here a summary is there at once, because no clock runs in the demo. */
const viewOf = (viewer: Viewer) =>
  mockDb.homeViews.find((row) => row.tenantId === viewer.tenantId && row.userId === viewer.userId);

/** The Monday of the week of `day`. */
function monday(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return daysBefore(day, (weekday + 6) % 7);
}

function counted(ctx: Ctx, open: ReadonlyMap<string, FigureSource>, codes: readonly string[]) {
  const figures = codes.flatMap((code) => open.get(code) ?? []);
  return block(ctx, { figures, series: [] }).figures;
}

function answer(viewer: Viewer) {
  const now = new Date();
  const ctx = contextOf(viewer, now);
  const open = openFigures(ctx);
  const view = viewOf(viewer);
  const codes = (view?.codes ?? []).filter((code) => open.has(code));
  const figures = counted(ctx, open, codes);
  const weekly = view?.weekly === true && codes.length > 0;
  const plain = figures.map((row) => ({ ...row, previous: null, on: null, missing: 0 }));
  return ok(MyNumbersSchema, {
    codes,
    weekly,
    choices: [...open.values()].map(({ code, moduleId }) => ({ code, moduleId })),
    figures,
    week: weekly && plain.length > 0 ? { startsOn: monday(ctx.today), figures: plain } : null,
    generatedAt: now.toISOString(),
  });
}

export const myNumbersHandlers = [
  get("/me/numbers", { module: "M28" }, ({ viewer }) => answer(viewer)),
  writeRoute("put", "/me/numbers", { module: "M28", permission: null }, async (ctx) => {
    const { viewer } = ctx;
    const input = await readBody(ctx.request, MyNumbersInputSchema);
    const figures = contextOf(viewer, new Date());
    if (!isStaff(figures)) throw new ApiFailure("forbidden");
    const open = openFigures(figures);
    if (input.codes.some((code: HomeFigureCode) => !open.has(code))) {
      throw new ApiFailure("invalid_request", [
        { path: "codes", message: "must be figures you may open" },
      ]);
    }
    const view = viewOf(viewer);
    if (view) Object.assign(view, input);
    else mockDb.homeViews.push({ tenantId: viewer.tenantId, userId: viewer.userId, ...input });
    await appendAudit(viewer, {
      module: "M28",
      action: "m28.homeView.saved",
      targetType: "user",
      targetId: viewer.userId,
      fields: ["codes", "weekly"],
    });
    return answer(viewer);
  }),
];
