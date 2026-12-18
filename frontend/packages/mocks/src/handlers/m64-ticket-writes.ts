import {
  DoorCheckInInputSchema,
  EventRegistrationInputSchema,
  EventRegistrationSchema,
  type EventRegistration,
  type Wallet,
} from "@nexus/contracts";
import { ApiFailure, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { ledClubIds, registrationResponseSchema, scopedRegistrations, staffProfileId } from "./m64";
import { found } from "./route";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { appendAudit, json, newId, writeRoute } from "./write";
import { invalidWalletInput, walletInput as input } from "./m56-writes";

export const MANAGE = "m64.events.manage";
export const REGISTER = "m64.registration.create";
export interface Context {
  viewer: Viewer;
  staffId: string | null;
  raw: unknown;
  id: string;
  now: string;
}
interface Result {
  row: { id: string };
  targetType: string;
  status: 200 | 201;
  fields: string[];
  apply: () => void;
}
const states = new WeakMap<
  object,
  { replay: Map<string, Result>; pending: Map<string, Promise<unknown>> }
>();

export { walletInput as input } from "./m56-writes";
function invalid(path: string): never {
  throw invalidWalletInput(path);
}
export function tenantRow<T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  tenantId: string,
  id: string,
): T {
  return found(rows.find((row) => row.tenantId === tenantId && row.id === id));
}
export function save<T extends { id: string }>(
  rows: T[],
  row: T,
  targetType: string,
  previous?: T,
  fields = Object.keys(row),
): Result {
  return {
    row,
    targetType,
    status: previous ? 200 : 201,
    fields,
    apply: () => {
      if (previous) rows[rows.indexOf(previous)] = row;
      else rows.push(row);
    },
  };
}

export function writeM64(
  method: "post" | "patch",
  path: string,
  permissions: string[],
  action: (ctx: Context) => Result | Response,
  staff = true,
  offline = false,
) {
  return writeRoute(
    method,
    path,
    { module: "M64", permission: null },
    async ({ viewer, request, params, url }) => {
      try {
        const permission = permissions.find((code) => viewer.permissions.has(code));
        if (!permission) throw new ApiFailure("forbidden");
        const staffId = staffProfileId(viewer);
        if ((staff || permission === MANAGE) && !staffId) throw new ApiFailure("forbidden");
        const key = request.headers.get("Idempotency-Key")?.trim();
        if (!offline && !key) invalid("Idempotency-Key");
        const { tenantId, userId } = viewer;
        const replayKey = JSON.stringify([tenantId, userId, method, url.pathname, key]);
        const raw: unknown = await request.json().catch(() => undefined);
        let state = states.get(mockDb.campusEvents);
        if (!state) {
          state = { replay: new Map(), pending: new Map() };
          states.set(mockDb.campusEvents, state);
        }
        const { replay, pending } = state;
        const respond = (result: Result) =>
          json(
            result.targetType === "eventRegistration"
              ? registrationResponseSchema(viewer).parse(result.row)
              : result.row,
            result.status,
          );
        const write = (pending.get(tenantId) ?? Promise.resolve()).then(async () => {
          const cached = offline ? undefined : replay.get(replayKey);
          if (cached) {
            if (cached.targetType === "eventRegistration")
              found(scopedRegistrations(viewer).find((r) => r.id === cached.row.id));
            if (cached.targetType === "clubMembership" && permission !== MANAGE) {
              const member = tenantRow(mockDb.clubMemberships, tenantId, cached.row.id);
              if (!ledClubIds(viewer).has(member.clubId)) throw new ApiFailure("not_found");
            }
            return respond(cached);
          }
          const result = action({
            viewer,
            staffId,
            raw,
            id: params["id"] ?? "",
            now: new Date().toISOString(),
          });
          if (result instanceof Response) return result;
          await appendAudit(viewer, {
            module: "M64",
            action: permission,
            targetType: result.targetType,
            targetId: result.row.id,
            fields: result.fields,
          });
          result.apply();
          if (!offline) replay.set(replayKey, result);
          return respond(result);
        });
        const tail = write.catch(() => undefined);
        pending.set(tenantId, tail);
        try {
          return await write;
        } finally {
          if (pending.get(tenantId) === tail) pending.delete(tenantId);
        }
      } catch (error) {
        if (error instanceof Response) return error;
        throw error;
      }
    },
  );
}

export function reservedTickets(tenantId: string, eventId: string) {
  return mockDb.eventRegistrations
    .filter(
      (r) =>
        r.tenantId === tenantId &&
        r.eventId === eventId &&
        (r.status === "registered" || r.status === "attended"),
    )
    .reduce((sum, r) => sum + r.ticketCount, 0);
}

function walletPosting(
  ctx: Context,
  wallet: Wallet,
  id: string,
  amount: number,
  currency: string,
  kind: "purchase" | "refund",
) {
  const entry = prepareWalletEntry(wallet, {
    id: newId("wallet-entry"),
    tenantId: wallet.tenantId,
    walletId: wallet.id,
    kind,
    amount,
    currency,
    sourceModule: "M64",
    sourceRefId: id,
    reversesEntryId: null,
    at: ctx.now,
    recordedByStaffProfileId: ctx.staffId,
    clientId: null,
    deviceId: null,
  });
  return { entry, apply: () => appendWalletEntry(wallet, entry) };
}

function register(ctx: Context) {
  const { viewer } = ctx;
  const { tenantId } = viewer;
  const data = input(EventRegistrationInputSchema, ctx.raw);
  const event = tenantRow(mockDb.campusEvents, tenantId, data.eventId);
  const manager = viewer.permissions.has(MANAGE);
  if (data.attendeeKind === "learner" || data.attendeeKind === "staff") {
    const profile = tenantRow(mockDb.roleProfiles, tenantId, data.attendeeRefId ?? "");
    if (profile.kind !== data.attendeeKind) throw new ApiFailure("not_found");
    if (!manager) {
      if (data.attendeeKind === "staff" && profile.id !== ctx.staffId)
        throw new ApiFailure("not_found");
      if (
        data.attendeeKind === "learner" &&
        !mockDb.learners.some(
          (l) =>
            l.tenantId === tenantId &&
            l.personId === profile.personId &&
            ownLearnerIds(viewer).has(l.id),
        )
      )
        throw new ApiFailure("not_found");
    }
  } else if (data.attendeeKind === "guardian") {
    if (!manager && data.attendeeRefId !== viewer.personId) throw new ApiFailure("not_found");
    if (
      !mockDb.guardianRelationships.some(
        (r) => r.tenantId === tenantId && r.guardianPersonId === data.attendeeRefId,
      )
    )
      throw new ApiFailure("not_found");
  } else if (!manager) throw new ApiFailure("not_found");
  const audience = {
    learner: "learners",
    staff: "staff",
    guardian: "guardians",
    guest: "public",
  } as const;
  if (event.status !== "published" || !event.audiences.includes(audience[data.attendeeKind]))
    throw new ApiFailure("conflict");
  if (
    (data.payment === "free") !== (event.ticketPrice === null) ||
    (data.payment === "wallet" && data.attendeeKind !== "learner")
  )
    invalid("payment");
  const full =
    event.capacity !== null &&
    reservedTickets(tenantId, event.id) + data.ticketCount > event.capacity;
  if (full && data.payment !== "free") throw new ApiFailure("conflict");
  if (
    mockDb.eventRegistrations.some(
      (r) =>
        r.tenantId === tenantId &&
        r.eventId === event.id &&
        r.attendeeKind === data.attendeeKind &&
        r.attendeeRefId === data.attendeeRefId &&
        r.guestName === data.guestName &&
        r.status !== "cancelled" &&
        r.status !== "no_show",
    )
  )
    throw new ApiFailure("conflict");
  const id = newId("event-registration");
  const posting =
    data.payment === "wallet"
      ? walletPosting(
          ctx,
          found(
            mockDb.wallets.find(
              (w) =>
                w.tenantId === tenantId &&
                w.holderKind === "learner" &&
                w.holderRefId === data.attendeeRefId,
            ),
          ),
          id,
          -(event.ticketPrice ?? 0) * data.ticketCount,
          event.currency ?? "",
          "purchase",
        )
      : undefined;
  const row = input(EventRegistrationSchema, {
    ...data,
    id,
    tenantId,
    status: full ? "waitlisted" : "registered",
    walletEntryId: posting?.entry.id ?? null,
    checkedInAt: null,
    clientId: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  const result = save(mockDb.eventRegistrations, row, "eventRegistration");
  return {
    ...result,
    apply: () => {
      posting?.apply();
      result.apply();
    },
  };
}

function cancel(ctx: Context) {
  const previous = found(scopedRegistrations(ctx.viewer).find((r) => r.id === ctx.id));
  if (previous.status !== "registered" && previous.status !== "waitlisted")
    throw new ApiFailure("conflict");
  const event = tenantRow(mockDb.campusEvents, previous.tenantId, previous.eventId);
  const entry =
    previous.walletEntryId === null
      ? undefined
      : tenantRow(mockDb.walletEntries, previous.tenantId, previous.walletEntryId);
  const posting = entry
    ? walletPosting(
        ctx,
        tenantRow(mockDb.wallets, previous.tenantId, entry.walletId),
        previous.id,
        -entry.amount,
        entry.currency,
        "refund",
      )
    : undefined;
  const row = input(EventRegistrationSchema, {
    ...previous,
    status: "cancelled",
    updatedAt: ctx.now,
  });
  const result = save(mockDb.eventRegistrations, row, "eventRegistration", previous);
  const promoted: [EventRegistration, EventRegistration][] = [];
  if (previous.status === "registered") {
    let space =
      (event.capacity ?? Infinity) -
      reservedTickets(previous.tenantId, event.id) +
      previous.ticketCount;
    for (const waiting of mockDb.eventRegistrations
      .filter(
        (r) =>
          r.tenantId === previous.tenantId &&
          r.eventId === event.id &&
          r.status === "waitlisted" &&
          r.payment === "free",
      )
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      if (waiting.ticketCount > space) continue;
      space -= waiting.ticketCount;
      promoted.push([
        waiting,
        input(EventRegistrationSchema, { ...waiting, status: "registered", updatedAt: ctx.now }),
      ]);
    }
  }
  return {
    ...result,
    apply: () => {
      posting?.apply();
      result.apply();
      for (const [old, next] of promoted)
        mockDb.eventRegistrations[mockDb.eventRegistrations.indexOf(old)] = next;
    },
  };
}

function checkIn(ctx: Context) {
  const previous = tenantRow(mockDb.eventRegistrations, ctx.viewer.tenantId, ctx.id);
  const data = input(DoorCheckInInputSchema, ctx.raw);
  if (previous.status === "attended" && previous.clientId === data.clientId)
    return json(registrationResponseSchema(ctx.viewer).parse(previous));
  if (previous.status !== "registered" || Date.parse(data.at) > Date.parse(ctx.now) + 300_000)
    throw new ApiFailure("conflict");
  const row = input(EventRegistrationSchema, {
    ...previous,
    status: "attended",
    checkedInAt: data.at,
    clientId: data.clientId,
    updatedAt: ctx.now,
  });
  return save(mockDb.eventRegistrations, row, "eventRegistration", previous, [
    "status",
    "checkedInAt",
    "clientId",
    "updatedAt",
  ]);
}

export const m64TicketWriteHandlers = [
  writeM64("post", "/event-registrations", [MANAGE, REGISTER], register, false),
  writeM64("post", "/event-registrations/:id/cancel", [MANAGE, REGISTER], cancel, false),
  writeM64("post", "/event-registrations/:id/check-in", [MANAGE, REGISTER], checkIn, true, true),
];
