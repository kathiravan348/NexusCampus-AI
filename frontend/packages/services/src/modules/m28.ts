import {
  AttentionSchema,
  ChildrenHomeSchema,
  HomeFiguresSchema,
  KpiSchema,
  ModuleFiguresSchema,
  MyNumbersSchema,
  RoleHomeSchema,
  type MyNumbersInput,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";
import { useOnlineWrite } from "./online-write";

const DashboardKpis = KpiSchema.array();

export function useRoleHome() {
  return useScopedQuery(queryKeys.m28.roleHome, (c, signal) =>
    c.get("/me/home", RoleHomeSchema, undefined, { signal }),
  );
}

/** What waits for the viewer: counts only, kept on the device like the other home figures. */
export function useAttention() {
  return useScopedQuery(queryKeys.m28.attention, (c, signal) =>
    c.get("/me/attention", AttentionSchema, undefined, { signal }),
  );
}

/** The first figures of the viewer's work: sums and shares only. */
export function useHomeFigures() {
  return useScopedQuery(queryKeys.m28.figures, (c, signal) =>
    c.get("/me/figures", HomeFiguresSchema, undefined, { signal }),
  );
}

/** The dashboard of one module: sums and shares only. */
export function useModuleFigures(moduleId: string) {
  return useScopedQuery(
    (scope) => queryKeys.m28.moduleFigures(scope, moduleId),
    (c, signal) => c.get(`/module-figures/${moduleId}`, ModuleFiguresSchema, undefined, { signal }),
  );
}

/** The person's own numbers and their last weekly summary. */
export function useMyNumbers() {
  return useScopedQuery(queryKeys.m28.numbers, (c, signal) =>
    c.get("/me/numbers", MyNumbersSchema, undefined, { signal }),
  );
}

export function useSaveMyNumbers() {
  return useOnlineWrite(
    "PUT",
    (body: MyNumbersInput) => ({ path: "/me/numbers", body }),
    MyNumbersSchema,
    [queryKeys.m28.numbers],
  );
}

/** What waits and the first figures for each child of a guardian, or for the learner. */
export function useChildrenHome() {
  return useScopedQuery(queryKeys.m28.children, (c, signal) =>
    c.get("/me/children", ChildrenHomeSchema, undefined, { signal }),
  );
}

export function useDashboardKpis() {
  return useScopedQuery(queryKeys.m28.dashboardKpis, (c, signal) =>
    c.get("/dashboards/kpis", DashboardKpis, undefined, { signal }),
  );
}
