import {
  MusterEntryInputSchema,
  MusterEntrySchema,
  ReunificationInputSchema,
  ReunificationSchema,
  type ReunificationInput,
} from "@nexus/contracts";
import { ApiFailure, tenantDate } from "../context";
import { mockDb } from "../db";
import { AUTHORISED_PICKUPS, GUARDIAN_RELATIONSHIPS } from "../fixtures/families";
import {
  MUSTER,
  invalidM85Input,
  m85Input,
  ownM85Row,
  postM85,
  type M85WriteContext,
} from "./m85-writes";
import { found } from "./route";

const FIVE_MINUTES_MS = 5 * 60_000;

type OfflineRow = {
  readonly tenantId: string;
  readonly clientId: string;
  readonly recordedByStaffProfileId: string;
};

function savedRow<T extends OfflineRow>(
  rows: readonly T[],
  ctx: M85WriteContext,
  clientId: string,
) {
  const saved = rows.find((row) => row.tenantId === ctx.tenantId && row.clientId === clientId);
  if (saved && saved.recordedByStaffProfileId !== ctx.staffProfileId) {
    throw new ApiFailure("conflict");
  }
  return saved;
}

function rollEvent(ctx: M85WriteContext, eventId: string) {
  const event = found(ownM85Row(mockDb.emergencyEvents, ctx, eventId));
  if (event.status === "cancelled") throw new ApiFailure("conflict");
  return event;
}

function recordMusterEntry(ctx: M85WriteContext) {
  const body = m85Input(MusterEntryInputSchema, ctx.raw);
  const saved = savedRow(mockDb.musterEntries, ctx, body.clientId);
  if (saved) return { status: 200, body: MusterEntrySchema.parse(saved) } as const;

  const event = rollEvent(ctx, body.eventId);
  const at = Date.parse(body.at);
  if (
    at > ctx.now.getTime() + FIVE_MINUTES_MS ||
    at < Date.parse(event.startedAt) ||
    (event.endedAt !== null && at > Date.parse(event.endedAt))
  ) {
    throw invalidM85Input("at");
  }

  if (body.personKind === "visitor") {
    if (!ownM85Row(mockDb.visitorPasses, ctx, body.personRefId)) {
      throw invalidM85Input("personRefId");
    }
  } else {
    const profile = ownM85Row(mockDb.roleProfiles, ctx, body.personRefId);
    if (profile?.kind !== body.personKind) throw invalidM85Input("personRefId");
    if (body.status === "released" && body.personKind === "learner") {
      const learner = mockDb.learners.find(
        (row) => row.tenantId === ctx.tenantId && row.personId === profile.personId,
      );
      const released = mockDb.reunifications.some(
        (row) =>
          row.tenantId === ctx.tenantId &&
          row.eventId === event.id &&
          row.learnerId === learner?.id,
      );
      if (!released) throw invalidM85Input("status");
    }
  }

  const entry = MusterEntrySchema.parse({
    ...body,
    id: `muster-entry-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    recordedByStaffProfileId: ctx.staffProfileId,
  });
  mockDb.musterEntries.push(entry);
  return { status: 201, body: entry } as const;
}

function checkCollector(ctx: M85WriteContext, body: ReunificationInput, learnerPersonId: string) {
  const date = tenantDate(ctx.tenantId, new Date(body.releasedAt));
  if (body.collectorKind === "guardian") {
    // These relationships derive from GUARDIAN_LINKS and also carry pickup restrictions.
    const allowed = GUARDIAN_RELATIONSHIPS.some(
      (row) =>
        row.tenantId === ctx.tenantId &&
        row.learnerPersonId === learnerPersonId &&
        row.guardianPersonId === body.collectorRefId &&
        row.pickupRight === "allowed" &&
        row.effectiveFrom <= date &&
        (row.effectiveTo === null || row.effectiveTo >= date),
    );
    if (!allowed) throw invalidM85Input("collectorRefId");
  }
  if (body.collectorKind === "authorised_person") {
    const pickup = ownM85Row(AUTHORISED_PICKUPS, ctx, body.collectorRefId);
    if (
      !pickup ||
      pickup.learnerPersonId !== learnerPersonId ||
      pickup.validFrom > date ||
      (pickup.validTo !== null && pickup.validTo < date)
    ) {
      throw invalidM85Input("collectorRefId");
    }
  }
}

function recordReunification(ctx: M85WriteContext) {
  const body = m85Input(ReunificationInputSchema, ctx.raw);
  const rows = mockDb.reunifications;
  const saved = savedRow(rows, ctx, body.clientId);
  if (saved) return { status: 200, body: ReunificationSchema.parse(saved) } as const;

  rollEvent(ctx, body.eventId);
  const learner = ownM85Row(mockDb.learners, ctx, body.learnerId);
  if (!learner) throw invalidM85Input("learnerId");
  checkCollector(ctx, body, learner.personId);
  if (
    rows.some(
      (row) =>
        row.tenantId === ctx.tenantId &&
        row.eventId === body.eventId &&
        row.learnerId === learner.id,
    )
  ) {
    throw new ApiFailure("conflict");
  }

  const release = ReunificationSchema.parse({
    ...body,
    id: `reunification-${globalThis.crypto.randomUUID()}`,
    tenantId: ctx.tenantId,
    recordedByStaffProfileId: ctx.staffProfileId,
  });
  rows.push(release);
  return { status: 201, body: release } as const;
}

export const m85RollWriteHandlers = [
  postM85("/muster-entries", [MUSTER], recordMusterEntry),
  postM85("/reunifications", [MUSTER], recordReunification),
];
