import { BusMessageSchema, pageSchema, type BusMessage } from "@nexus/contracts";
import { ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import { get, list } from "./route";
export const busMessageHandlers = [
  get("/bus-messages", { module: "M52", permission: "m52.transport.read" }, (ctx) => {
    const { tenantId, personId } = ctx.viewer;
    const today = tenantDate(tenantId);
    const links = ofTenant(mockDb.guardianRelationships, tenantId).filter(
      (g) =>
        g.guardianPersonId === personId &&
        g.parentalResponsibility &&
        g.pickupRight !== "court_restricted" &&
        g.effectiveFrom <= today &&
        (!g.effectiveTo || g.effectiveTo >= today),
    );
    const rows: BusMessage[] = [];
    for (const scan of ofTenant(mockDb.boardingScans, tenantId)) {
      if (scan.event === "absent") continue;
      const learner = ofTenant(mockDb.learners, tenantId).find((x) => x.id === scan.learnerId);
      if (
        !learner ||
        !links.some(
          (g) =>
            g.learnerPersonId === learner.personId &&
            g.effectiveFrom <= tenantDate(tenantId, scan.at),
        )
      )
        continue;
      const p = ofTenant(mockDb.people, tenantId).find((x) => x.id === learner.personId);
      const trip = ofTenant(mockDb.transportTrips, tenantId).find((x) => x.id === scan.tripId);
      const route = ofTenant(mockDb.transportRoutes, tenantId).find((x) => x.id === trip?.routeId);
      if (p && trip && route)
        rows.push({
          id: scan.id,
          name: p.preferredName || p.legalName,
          at: scan.at,
          event:
            scan.event === "alighted" &&
            trip.status === "completed" &&
            route.direction === "to_campus" &&
            ofTenant(mockDb.boardingScans, tenantId).some(
              (prior) =>
                prior.tripId === trip.id &&
                prior.learnerId === learner.id &&
                prior.event === "boarded" &&
                Date.parse(prior.at) <= Date.parse(scan.at),
            )
              ? "arrived"
              : scan.event,
        });
    }
    return list(
      ctx,
      rows.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id)),
      pageSchema(BusMessageSchema),
    );
  }),
];
