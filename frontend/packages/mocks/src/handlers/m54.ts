import {
  DailyMenuSchema,
  DemandForecastSchema,
  ForecastDecisionSchema,
  IdSchema,
  IsoDateSchema,
  MealPlanSchema,
  MealServiceSchema,
  MenuCategorySchema,
  MenuItemSchema,
  PosPaymentSchema,
  PosSaleSchema,
  PreOrderSchema,
  PreOrderStatusSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list, ok, sorted, newest } from "./route";

const READ = { module: "M54", permission: "m54.menu.read" } as const;
const MANAGE = { module: "M54", permission: "m54.menu.manage" } as const;

function inLearnerScope<T extends { tenantId: string; learnerId: string }>(
  rows: readonly T[],
  viewer: Viewer,
): T[] {
  const tenantRows = ofTenant(rows, viewer.tenantId);
  if (viewer.permissions.has(MANAGE.permission)) return tenantRows;

  const learnerIds = ownLearnerIds(viewer);
  return tenantRows.filter((row) => learnerIds.has(row.learnerId));
}

function invalidFilter(path: string): never {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid filter value" }]);
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalidFilter(key);
  return parsed.data;
}

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

export const m54Handlers = [
  get("/menu-items", READ, (ctx) => {
    const category = filterValue(ctx.url, "category", MenuCategorySchema);
    const active = ctx.url.searchParams.get("active")?.trim() ?? null;
    if (active !== null && active !== "true" && active !== "false") invalidFilter("active");
    const rows = ofTenant(mockDb.menuItems, ctx.viewer.tenantId).filter(
      (row) =>
        (category === null || row.category === category) &&
        (active === null || row.active === (active === "true")),
    );
    return list(ctx, rows, pageSchema(MenuItemSchema));
  }),
  get("/daily-menus", READ, (ctx) => {
    const service = filterValue(ctx.url, "service", MealServiceSchema);
    const from = filterValue(ctx.url, "from", IsoDateSchema);
    const rows = ofTenant(mockDb.dailyMenus, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (service === null || row.service === service) && (from === null || row.date >= from),
      )
      .sort((a, b) => b.date.localeCompare(a.date));
    return list(ctx, rows, pageSchema(DailyMenuSchema));
  }),
  get("/daily-menus/:id", READ, (ctx) => {
    const rows = ofTenant(mockDb.dailyMenus, ctx.viewer.tenantId);
    return ok(DailyMenuSchema, found(rows.find((row) => row.id === ctx.params["id"])));
  }),
  get("/meal-plans", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", MealPlanSchema.shape.status);
    const rows = inLearnerScope(mockDb.mealPlans, ctx.viewer).filter(
      (row) => status === null || row.status === status,
    );
    return list(
      ctx,
      sorted(
        rows,
        newest((row) => row.startsOn),
      ),
      pageSchema(MealPlanSchema),
    );
  }),
  get("/pre-orders", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", PreOrderStatusSchema);
    const dailyMenuId = filterValue(ctx.url, "dailyMenuId", IdSchema);
    const rows = inLearnerScope(mockDb.preOrders, ctx.viewer)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (dailyMenuId === null || row.dailyMenuId === dailyMenuId),
      )
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(PreOrderSchema));
  }),
  get("/pos-sales", MANAGE, (ctx) => {
    const payment = filterValue(ctx.url, "payment", PosPaymentSchema);
    const rows = ofTenant(mockDb.posSales, ctx.viewer.tenantId)
      .filter((row) => payment === null || row.payment === payment)
      .sort(newestFirst((row) => row.at));
    return list(ctx, rows, pageSchema(PosSaleSchema));
  }),
  get("/demand-forecasts", MANAGE, (ctx) => {
    const decision = filterValue(ctx.url, "decision", ForecastDecisionSchema);
    const dailyMenuId = filterValue(ctx.url, "dailyMenuId", IdSchema);
    const rows = ofTenant(mockDb.demandForecasts, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (decision === null || row.decision === decision) &&
          (dailyMenuId === null || row.dailyMenuId === dailyMenuId),
      )
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(DemandForecastSchema));
  }),
];
