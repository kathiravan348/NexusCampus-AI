import { LogbookEntrySchema, LogbookWeekInputSchema } from "@nexus/contracts";
import { ApiFailure, apiError } from "../context";
import { mockDb } from "../db";
import { ownIds } from "./m68";
import { create, input, tenantRow, update, writeM68 } from "./m68-writes";
import { json, newId } from "./write";

export const m68LogbookWriteHandlers = [
  writeM68(
    "post",
    "/logbook-entries",
    "m68.logbook.write",
    (ctx) => {
      const own = ownIds(ctx.viewer);
      const raw = ctx.raw;
      if (
        typeof raw !== "object" ||
        raw === null ||
        !("internshipId" in raw) ||
        typeof raw.internshipId !== "string" ||
        !own.has(raw.internshipId)
      )
        throw new ApiFailure("not_found");
      const internship = tenantRow(mockDb.internships, ctx.tenantId, raw.internshipId);
      const body = input(LogbookWeekInputSchema, raw);
      const { submit, ...data } = body;
      const status = submit ? "submitted" : "draft";
      const existing = mockDb.logbookEntries.find(
        (row) => row.tenantId === ctx.tenantId && row.clientId === body.clientId,
      );
      if (existing) {
        if (!own.has(existing.internshipId)) throw new ApiFailure("not_found");
        if (
          existing.internshipId !== body.internshipId ||
          existing.weekStarting !== body.weekStarting
        )
          throw new ApiFailure("conflict");
        if (existing.status === "submitted" || existing.status === "approved") {
          if (
            !submit ||
            existing.tasks !== body.tasks ||
            existing.learning !== body.learning ||
            existing.hours !== body.hours ||
            existing.deviceId !== body.deviceId
          )
            throw new ApiFailure("conflict");
          return json(input(LogbookEntrySchema, existing));
        }
        const row = input(LogbookEntrySchema, { ...existing, ...data, status, updatedAt: ctx.now });
        return update(mockDb.logbookEntries, existing, row, "logbookEntry", [
          "tasks",
          "learning",
          "hours",
          "deviceId",
          "status",
          "updatedAt",
        ]);
      }
      if (internship.status !== "active") throw new ApiFailure("conflict");
      if (
        new Date(body.weekStarting).getUTCDay() !== 1 ||
        body.weekStarting < internship.startsOn ||
        body.weekStarting > internship.endsOn
      )
        throw apiError(422, "invalid_request", [
          { path: "weekStarting", message: "Invalid field" },
        ]);
      if (
        mockDb.logbookEntries.some(
          (row) =>
            row.tenantId === ctx.tenantId &&
            row.internshipId === internship.id &&
            row.weekStarting === body.weekStarting,
        )
      )
        throw new ApiFailure("conflict");
      return create(
        mockDb.logbookEntries,
        input(LogbookEntrySchema, {
          ...data,
          id: newId("logbook-entry"),
          tenantId: ctx.tenantId,
          status,
          supervisorComment: null,
          approvedAt: null,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        }),
        "logbookEntry",
      );
    },
    true,
  ),
];
