import { AttentionSchema, HomeFiguresSchema, KpiSchema, RoleHomeSchema } from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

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

export function useDashboardKpis() {
  return useScopedQuery(queryKeys.m28.dashboardKpis, (c, signal) =>
    c.get("/dashboards/kpis", DashboardKpis, undefined, { signal }),
  );
}
