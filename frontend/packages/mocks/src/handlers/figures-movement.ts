import type { TransportTrip, VisitorPass } from "@nexus/contracts";
import { tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { figure, rows, type Ctx, type Found, type Home } from "./figures-parts";
import { collectedToday } from "./gate-pickup";
import { dutyStaff } from "./m52-trip-writes";
import { campusesWithin } from "./m61Places";
import { learnersAt } from "./places";

/** The backend's `m28/home_movement.py`: numbers of today only. */
type Day = Pick<Ctx, "viewer" | "today">;

export function tripsToday(ctx: Day, right: string): TransportTrip[] {
  const campuses = campusesWithin(ctx.viewer, right);
  const routes = new Set(
    rows(ctx, mockDb.transportRoutes)
      .filter((row) => campuses.has(row.campusId))
      .map((row) => row.id),
  );
  return rows(ctx, mockDb.transportTrips).filter(
    (row) => row.date === ctx.today && row.status !== "cancelled" && routes.has(row.routeId),
  );
}

/** Trips of today that have not started and have nobody to take attendance. */
export const tripsNoTaker = (ctx: Day, right: string) =>
  tripsToday(ctx, right).filter(
    (row) => row.status === "scheduled" && !dutyStaff.get(row)?.takerId,
  );

function visitors(viewer: Viewer, right: string, status: VisitorPass["status"]): VisitorPass[] {
  const campuses = campusesWithin(viewer, right);
  return rows({ viewer }, mockDb.visitorPasses).filter(
    (row) => row.status === status && campuses.has(row.campusId),
  );
}

/** Visitors still inside after the end of their visit. */
export const visitorsLate = (viewer: Viewer, right: string, at = new Date()) =>
  visitors(viewer, right, "checked_in").filter((row) => Date.parse(row.expectedTo) < +at);

const count = (items: readonly unknown[]): Found => ({ value: items.length });

function visitorsExpected({ viewer, today }: Ctx, right: string): Found {
  return count(
    visitors(viewer, right, "pre_registered").filter(
      (row) =>
        tenantDate(viewer.tenantId, row.expectedFrom) <= today &&
        Date.parse(row.expectedTo) >= Date.now(),
    ),
  );
}

function childrenCollected(ctx: Ctx, right: string): Found {
  const reach = learnersAt(ctx.viewer, right);
  return count(
    rows(ctx, mockDb.learners).filter(
      (row) => reach.has(row.id) && collectedToday(row, ctx.viewer.tenantId, ctx.today),
    ),
  );
}

const MANAGE = "m52.transport.manage";
const VISITOR_READ = "m60.visitor.read";
const [TRIPS, GATE_PAGE] = ["/campus/transport", "/campus/visitors"];

export const TRANSPORT: Home = {
  home: "transport",
  fits: (ctx) => !ctx.leader && ctx.viewer.permissions.has(MANAGE),
  figures: [
    figure("tripsToday", "M52", MANAGE, "count", TRIPS, (ctx, right) =>
      count(tripsToday(ctx, right)),
    ),
    figure("tripsRunning", "M52", MANAGE, "count", TRIPS, (ctx, right) =>
      count(tripsToday(ctx, right).filter((row) => row.status === "running")),
    ),
    figure("tripsDelayed", "M52", MANAGE, "count", TRIPS, (ctx, right) =>
      count(
        tripsToday(ctx, right).filter(
          (row) => row.status === "running" && (row.delayMinutes ?? 0) > 0,
        ),
      ),
    ),
    figure("tripsNoTaker", "M52", MANAGE, "count", TRIPS, (ctx, right) =>
      count(tripsNoTaker(ctx, right)),
    ),
  ],
  series: [],
};

export const GATE: Home = {
  home: "gate",
  fits: (ctx) =>
    !ctx.leader &&
    ["m60.visitor.manage", "m60.gate.record"].some((right) => ctx.viewer.permissions.has(right)),
  figures: [
    figure("visitorsInside", "M60", VISITOR_READ, "count", GATE_PAGE, (ctx, right) =>
      count(visitors(ctx.viewer, right, "checked_in")),
    ),
    figure("visitorsExpected", "M60", VISITOR_READ, "count", GATE_PAGE, visitorsExpected),
    figure("visitorsLate", "M60", VISITOR_READ, "count", GATE_PAGE, (ctx, right) =>
      count(visitorsLate(ctx.viewer, right)),
    ),
    figure("childrenCollected", "M60", "m60.pickup.verify", "count", GATE_PAGE, childrenCollected),
  ],
  series: [],
};
