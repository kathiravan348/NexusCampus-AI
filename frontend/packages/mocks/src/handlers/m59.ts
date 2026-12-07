import {
  FacilityBookingSchema,
  MaintenanceAiTriageSchema,
  MaintenancePlanSchema,
  MaintenanceTicketSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

const BOOKING_READ = { module: "M59", permission: "m59.booking.read" } as const;
const TICKET_READ = {
  module: "M59",
  permission: ["m59.facility.manage", "m59.ticket.create"],
} as const;
const MANAGE = { module: "M59", permission: "m59.facility.manage" } as const;

function canManage(viewer: Viewer): boolean {
  return viewer.permissions.has("m59.facility.manage");
}

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export const m59Handlers = [
  get("/facility-bookings", BOOKING_READ, (ctx) => {
    const tenantRows = ofTenant(mockDb.facilityBookings, ctx.viewer.tenantId);
    const rows = canManage(ctx.viewer)
      ? tenantRows
      : tenantRows.filter((row) => row.bookedByPersonId === ctx.viewer.personId);
    return list(ctx, rows, pageSchema(FacilityBookingSchema));
  }),
  get("/maintenance-tickets", TICKET_READ, (ctx) => {
    const tenantRows = ofTenant(mockDb.maintenanceTickets, ctx.viewer.tenantId);
    const rows = canManage(ctx.viewer)
      ? tenantRows
      : tenantRows.filter((row) => row.reportedByPersonId === ctx.viewer.personId);
    return list(ctx, rows, pageSchema(MaintenanceTicketSchema));
  }),
  get("/maintenance-tickets/:id", TICKET_READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.maintenanceTickets, ctx.viewer.tenantId).find(
        (item) => item.id === ctx.params["id"],
      ),
    );
    if (!canManage(ctx.viewer) && row.reportedByPersonId !== ctx.viewer.personId) {
      throw new ApiFailure("not_found");
    }
    return ok(MaintenanceTicketSchema, row);
  }),
  get("/maintenance-plans", MANAGE, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.maintenancePlans, ctx.viewer.tenantId),
      pageSchema(MaintenancePlanSchema),
    ),
  ),
  get("/maintenance-ai-triages", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const ticketId = tenantFilter(mockDb.maintenanceTickets, tenantId, ctx.url, "ticketId");
    const rows = ofTenant(mockDb.maintenanceAiTriages, tenantId).filter(
      (row) => ticketId === null || row.ticketId === ticketId,
    );
    return list(ctx, rows, pageSchema(MaintenanceAiTriageSchema));
  }),
];
