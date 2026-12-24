import {
  MenuItemInputSchema,
  MenuItemSchema,
  DailyMenuInputSchema,
  DailyMenuSchema,
  MealPlanInputSchema,
  MealPlanSchema,
  MealPlanStatusInputSchema,
  PreOrderInputSchema,
  PreOrderSchema,
  ForecastDecisionInputSchema,
  DemandForecastSchema,
  type MenuItem,
} from "@nexus/contracts";
import type { ZodType } from "zod";
import { ApiFailure, apiError, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found } from "./route";
import { appendAudit, json, newId, writeRoute } from "./write";

const MANAGE = "m54.menu.manage";
const ORDER = "m54.preorder.create";

interface Context {
  viewer: Viewer;
  tenantId: string;
  staffId: string;
  id: string | undefined;
  raw: unknown;
  now: string;
}

interface Result {
  row: { id: string };
  status: 200 | 201;
  targetType: string;
  fields: string[];
  apply: () => void;
  override?: boolean;
  /** Other rows this write changed: audited after the main row. */
  also?: { targetType: string; targetId: string; fields: string[] }[];
}

const states = new WeakMap<
  object,
  {
    rows: Map<string, Result["row"]>;
    pending: Map<string, Promise<unknown>>;
  }
>();

export function input<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw apiError(
      422,
      "invalid_request",
      parsed.error.issues.map(({ path }) => ({
        path: path.join(".") || "body",
        message: "Invalid field",
      })),
    );
  }
  return parsed.data;
}

export function tenantRow<T extends { tenantId: string; id: string }>(
  rows: readonly T[],
  tenantId: string,
  id: string | null | undefined,
): T {
  return found(rows.find((row) => row.tenantId === tenantId && row.id === id));
}

/** The learner's allergies that these items touch. */
export function allergyMatches(tenantId: string, learnerId: string, items: readonly MenuItem[]) {
  return mockDb.allergies.filter(
    (row) =>
      row.tenantId === tenantId &&
      row.learnerId === learnerId &&
      items.some((item) => item.allergenTags.some((tag) => row.allergenTags.includes(tag))),
  );
}

export function writeM54(
  method: "post" | "patch",
  path: string,
  permission: string,
  action: (ctx: Context) => Result | Response,
  till = false,
) {
  return writeRoute(method, path, { module: "M54", permission }, async (ctx) => {
    const { viewer, request, url, params } = ctx;
    const { tenantId, userId, personId } = viewer;
    const today = tenantDate(tenantId, new Date());
    const staff = mockDb.roleProfiles.find(
      (row) =>
        row.tenantId === tenantId &&
        row.personId === personId &&
        row.kind === "staff" &&
        row.status === "active" &&
        row.effectiveFrom <= today &&
        (row.effectiveTo === null || row.effectiveTo >= today),
    );
    if (permission !== ORDER && !staff) throw new ApiFailure("forbidden");
    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!till && !key)
      return apiError(422, "invalid_request", [
        { path: "Idempotency-Key", message: "Invalid field" },
      ]);
    const replay = till ? null : JSON.stringify([tenantId, userId, method, url.pathname, key]);
    const raw: unknown = await request.json().catch(() => undefined);
    let state = states.get(mockDb.menuItems);
    if (!state) {
      state = { rows: new Map(), pending: new Map() };
      states.set(mockDb.menuItems, state);
    }
    const { rows, pending } = state;
    const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
      const cached = replay === null ? undefined : rows.get(replay);
      if (cached) return json(cached);
      const result = action({
        viewer,
        tenantId,
        staffId: staff?.id ?? "",
        id: params["id"],
        raw,
        now: new Date().toISOString(),
      });
      if (result instanceof Response) return result;
      result.apply();
      await appendAudit(viewer, {
        module: "M54",
        action: permission,
        targetType: result.targetType,
        targetId: result.row.id,
        fields: result.fields,
      });
      for (const target of result.also ?? [])
        await appendAudit(viewer, { module: "M54", action: permission, ...target });
      if (result.override)
        await appendAudit(viewer, {
          module: "M54",
          action: "m54.allergy.override",
          targetType: result.targetType,
          targetId: result.row.id,
          fields: ["allergyOverride"],
        });
      if (replay !== null) rows.set(replay, result.row);
      return json(result.row, result.status);
    });
    const tail = write.catch(() => undefined);
    pending.set(tenantId, tail);
    try {
      return await write;
    } catch (error) {
      if (error instanceof Response) return error;
      throw error;
    } finally {
      if (pending.get(tenantId) === tail) pending.delete(tenantId);
    }
  });
}

function create<T extends { id: string }>(rows: T[], row: T, targetType: string): Result {
  return {
    row,
    status: 201,
    targetType,
    fields: Object.keys(row),
    apply: () => {
      rows.push(row);
    },
  };
}

function update<T extends { id: string }>(
  rows: T[],
  old: T,
  row: T,
  targetType: string,
  fields: string[],
): Result {
  return {
    row,
    status: 200,
    targetType,
    fields,
    apply: () => {
      rows[rows.indexOf(old)] = row;
    },
  };
}

function addItem(ctx: Context) {
  const row = input(MenuItemSchema, {
    ...input(MenuItemInputSchema, ctx.raw),
    tenantId: ctx.tenantId,
    id: newId("menu-item"),
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.menuItems, row, "menuItem");
}

function updateItem(ctx: Context) {
  const old = tenantRow(mockDb.menuItems, ctx.tenantId, ctx.id);
  const body = input(MenuItemInputSchema, ctx.raw);
  const row = input(MenuItemSchema, { ...old, ...body, updatedAt: ctx.now });
  return update(mockDb.menuItems, old, row, "menuItem", [...Object.keys(body), "updatedAt"]);
}

function activeItems(tenantId: string, ids: readonly string[]) {
  const items = ids.map((id) => tenantRow(mockDb.menuItems, tenantId, id));
  if (items.some((item) => !item.active)) throw new ApiFailure("conflict");
  return items;
}

function addMenu(ctx: Context) {
  const body = input(DailyMenuInputSchema, ctx.raw);
  tenantRow(mockDb.campuses, ctx.tenantId, body.campusId);
  activeItems(ctx.tenantId, body.itemIds);
  return create(
    mockDb.dailyMenus,
    input(DailyMenuSchema, {
      ...body,
      id: newId("daily-menu"),
      tenantId: ctx.tenantId,
      publishedAt: null,
    }),
    "dailyMenu",
  );
}

function publishMenu(ctx: Context) {
  const old = tenantRow(mockDb.dailyMenus, ctx.tenantId, ctx.id);
  if (old.publishedAt !== null) throw new ApiFailure("conflict");
  activeItems(ctx.tenantId, old.itemIds);
  const row = input(DailyMenuSchema, { ...old, publishedAt: ctx.now });
  return update(mockDb.dailyMenus, old, row, "dailyMenu", ["publishedAt"]);
}

function addPlan(ctx: Context) {
  const body = input(MealPlanInputSchema, ctx.raw);
  tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  return create(
    mockDb.mealPlans,
    input(MealPlanSchema, {
      ...body,
      id: newId("meal-plan"),
      tenantId: ctx.tenantId,
      status: "active",
    }),
    "mealPlan",
  );
}

function setPlan(ctx: Context) {
  const old = tenantRow(mockDb.mealPlans, ctx.tenantId, ctx.id);
  const row = input(MealPlanSchema, { ...old, ...input(MealPlanStatusInputSchema, ctx.raw) });
  return update(mockDb.mealPlans, old, row, "mealPlan", ["status"]);
}

function ownLearner(ctx: Context, id: string) {
  tenantRow(mockDb.learners, ctx.tenantId, id);
  if (!ownLearnerIds(ctx.viewer).has(id)) throw new ApiFailure("not_found");
}

function placeOrder(ctx: Context) {
  const body = input(PreOrderInputSchema, ctx.raw);
  ownLearner(ctx, body.learnerId);
  const menu = tenantRow(mockDb.dailyMenus, ctx.tenantId, body.dailyMenuId);
  if (!menu.publishedAt || menu.date < tenantDate(ctx.tenantId, new Date(ctx.now)))
    throw new ApiFailure("conflict");
  const items = activeItems(ctx.tenantId, body.itemIds);
  if (items.some((item) => !menu.itemIds.includes(item.id))) throw new ApiFailure("conflict");
  const row = input(PreOrderSchema, {
    ...body,
    id: newId("pre-order"),
    tenantId: ctx.tenantId,
    status:
      allergyMatches(ctx.tenantId, body.learnerId, items).length > 0 ? "refused_allergy" : "placed",
    placedByPersonId: ctx.viewer.personId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return create(mockDb.preOrders, row, "preOrder");
}

function cancelOrder(ctx: Context) {
  const old = tenantRow(mockDb.preOrders, ctx.tenantId, ctx.id);
  ownLearner(ctx, old.learnerId);
  if (old.status !== "placed") throw new ApiFailure("conflict");
  const row = input(PreOrderSchema, { ...old, status: "cancelled", updatedAt: ctx.now });
  return update(mockDb.preOrders, old, row, "preOrder", ["status", "updatedAt"]);
}

function decide(ctx: Context) {
  const old = tenantRow(mockDb.demandForecasts, ctx.tenantId, ctx.id);
  if (old.decision !== "pending") throw new ApiFailure("conflict");
  const body = input(ForecastDecisionInputSchema, ctx.raw);
  if (body.decision === "edited") {
    const menu = tenantRow(mockDb.dailyMenus, ctx.tenantId, old.dailyMenuId);
    for (const line of body.lines) {
      tenantRow(mockDb.menuItems, ctx.tenantId, line.itemId);
      if (!menu.itemIds.includes(line.itemId)) throw new ApiFailure("conflict");
    }
  }
  const row = input(DemandForecastSchema, {
    ...old,
    ...body,
    decidedAt: ctx.now,
    decidedByStaffProfileId: ctx.staffId,
  });
  return update(mockDb.demandForecasts, old, row, "demandForecast", [
    ...Object.keys(body),
    "decidedAt",
    "decidedByStaffProfileId",
  ]);
}

export const m54WriteHandlers = [
  writeM54("post", "/menu-items", MANAGE, addItem),
  writeM54("patch", "/menu-items/:id", MANAGE, updateItem),
  writeM54("post", "/daily-menus", MANAGE, addMenu),
  writeM54("post", "/daily-menus/:id/publish", MANAGE, publishMenu),
  writeM54("post", "/meal-plans", MANAGE, addPlan),
  writeM54("patch", "/meal-plans/:id", MANAGE, setPlan),
  writeM54("post", "/pre-orders", ORDER, placeOrder),
  writeM54("post", "/pre-orders/:id/cancel", ORDER, cancelOrder),
  writeM54("post", "/demand-forecasts/:id/decide", MANAGE, decide),
];
