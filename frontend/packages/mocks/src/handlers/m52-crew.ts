import { CrewReport, CrewAlert, pageSchema, type TransportTrip } from "@nexus/contracts";
import { ApiFailure, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { mine } from "./m52-duties";
import { MANAGE, tenantRow, writeM52, input } from "./m52-trip-writes";
import { found, get, list } from "./route";
import { json } from "./write";
type Row = {
  id: string;
  kind: "sos" | "defect" | "ready";
  at: string;
  checks: number;
  staff: string;
  acknowledged: boolean;
  trip: TransportTrip;
  vehicleId: string;
  clientId: string;
};
const rows = new WeakMap<object, Row[]>();
function all() {
  let data = rows.get(mockDb.transportTrips);
  if (!data) {
    data = [];
    rows.set(mockDb.transportTrips, data);
  }
  return data;
}
export function failed(trip: TransportTrip) {
  return (
    all()
      .filter((x) => x.trip.id === trip.id && x.vehicleId === trip.vehicleId && x.kind !== "sos")
      .sort((a, b) => b.at.localeCompare(a.at))[0]?.kind === "defect"
  );
}
/** Every SOS of the tenant, also after somebody took it over (NEX-870). */
export const sosReports = (tenantId: string) =>
  all().filter((row) => row.kind === "sos" && row.trip.tenantId === tenantId);
function receipt(row: Row) {
  return { id: row.id, kind: row.kind, acknowledged: row.acknowledged };
}
function visible(viewer: Viewer) {
  return all()
    .filter((x) => x.trip.tenantId === viewer.tenantId && x.kind !== "ready" && !x.acknowledged)
    .flatMap((x) => {
      const route = tenantRow(mockDb.transportRoutes, viewer.tenantId, x.trip.routeId);
      const c = tenantRow(mockDb.campuses, viewer.tenantId, route.campusId);
      if (
        ![MANAGE, x.kind === "sos" ? "m85.emergency.manage" : "m59.facility.manage"].every((p) =>
          allowedAt(viewer, p, c.institutionId, c.id),
        )
      )
        return [];
      return [
        {
          ...receipt(x),
          at: x.at,
          checks: x.checks,
          route: route.name,
          plate: tenantRow(mockDb.vehicles, viewer.tenantId, x.vehicleId).plate,
        },
      ];
    });
}
export const crewHandlers = [
  get("/bus-crew-reports", { module: "M52", permission: MANAGE }, (ctx) =>
    list(ctx, visible(ctx.viewer), pageSchema(CrewAlert)),
  ),
  writeM52(
    "post",
    "/bus-crew-reports",
    "m52.attendance.take",
    (ctx) => {
      const data = input(CrewReport, ctx.raw);
      const trip = tenantRow(mockDb.transportTrips, ctx.tenantId, data.tripId);
      if (!mine(ctx.viewer, trip) || trip.vehicleId !== data.vehicleId)
        throw new ApiFailure("not_found");
      const checks = Number(data.brakes) + 2 * Number(data.doors) + 4 * Number(data.kit);
      const kind = data.kind === "sos" ? "sos" : checks === 7 ? "ready" : "defect";
      const old = all().find(
        (x) => x.trip.tenantId === ctx.tenantId && x.clientId === data.clientId,
      );
      if (old) {
        if (
          old.staff !== ctx.staffId ||
          old.trip.id !== trip.id ||
          old.kind !== kind ||
          old.checks !== checks
        )
          throw new ApiFailure("conflict");
        return json(receipt(old));
      }
      if (
        tenantDate(ctx.tenantId, data.at) !== trip.date ||
        Date.parse(data.at) > Date.now() ||
        trip.status === "cancelled" ||
        (kind === "sos"
          ? trip.status === "completed" || tenantDate(ctx.tenantId) !== trip.date
          : trip.startedAt && data.at > trip.startedAt)
      )
        throw new ApiFailure("conflict");
      const row: Row = {
        id: crypto.randomUUID(),
        trip,
        kind,
        checks,
        staff: ctx.staffId,
        acknowledged: false,
        at: data.at,
        clientId: data.clientId,
        vehicleId: data.vehicleId,
      };
      return {
        row: receipt(row),
        status: 200,
        targetType: "busCrewReport",
        fields: ["kind", "checks", "at"],
        apply: () => all().push(row),
      };
    },
    true,
  ),
  writeM52("post", "/bus-crew-reports/:id/acknowledge", MANAGE, (ctx) => {
    const item = found(visible(ctx.viewer).find((x) => x.id === ctx.id));
    const row = found(all().find((x) => x.id === item.id && x.staff !== ctx.staffId));
    return {
      row: receipt({ ...row, acknowledged: true }),
      status: 200,
      targetType: "busCrewReport",
      fields: ["acknowledgedBy"],
      apply: () => {
        row.acknowledged = true;
      },
    };
  }),
];
