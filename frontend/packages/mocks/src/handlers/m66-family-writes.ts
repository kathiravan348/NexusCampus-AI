import {
  TripConsentInputSchema,
  TripConsentSchema,
  TripPaymentInputSchema,
  TripPaymentSchema,
  TripRollCallInputSchema,
  TripRollCallSchema,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { managedTripIds, maySign, scopedTrip, staffedTripIds } from "./m66";
import { checkTripConsentFile, m66FileHandlers } from "./m66-files";
import { currentVersion, FAMILY, RECORD, writeM66, type Context } from "./m66-writes";
import { create, input, tenantRow } from "./m53-writes";
import { found } from "./route";
import { appendWalletEntry, prepareWalletEntry } from "./wallet-ledger";
import { json, newId } from "./write";

function linked(ctx: Context, learnerId: string, guardianId: string) {
  const learner = tenantRow(mockDb.learners, ctx.tenantId, learnerId);
  return mockDb.guardianRelationships.some(
    (r) =>
      r.tenantId === ctx.tenantId &&
      r.guardianPersonId === guardianId &&
      r.learnerPersonId === learner.personId,
  );
}

function familyTrip(ctx: Context, tripId: string, learnerId: string, paper: boolean) {
  const trip = scopedTrip(ctx.viewer, tripId);
  if (
    !trip.learnerIds.includes(learnerId) ||
    (paper
      ? !ctx.staffId || !managedTripIds(ctx.viewer).has(tripId)
      : !ctx.guardian ||
        !ctx.viewer.permissions.has(FAMILY) ||
        !ownLearnerIds(ctx.viewer).has(learnerId) ||
        !linked(ctx, learnerId, ctx.viewer.personId))
  )
    throw new ApiFailure("not_found");
  if (trip.status === "planning" && !paper) throw new ApiFailure("not_found");
  return trip;
}

function consent(ctx: Context) {
  const body = input(TripConsentInputSchema, ctx.raw);
  const paper = body.signatureMethod === "paper_scan";
  if (!paper && body.signatureMethod !== "portal_click") throw new ApiFailure("not_found");
  const trip = paper
    ? familyTrip(ctx, body.tripId, body.learnerId, true)
    : scopedTrip(ctx.viewer, body.tripId);
  if (
    !trip.learnerIds.includes(body.learnerId) ||
    trip.status === "planning" ||
    (!paper && !maySign(ctx.viewer, body.learnerId))
  )
    throw new ApiFailure("not_found");
  const learner = tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  const person = tenantRow(mockDb.people, ctx.tenantId, learner.personId);
  if (paper && !person.isMinor) throw new ApiFailure("not_found");
  if (
    body.tripVersion !== trip.currentVersion &&
    (body.tripVersion !== undefined || !person.isMinor)
  )
    throw new ApiFailure("conflict");
  if (!["open_for_consent", "confirmed"].includes(trip.status)) throw new ApiFailure("conflict");
  const guardianPersonId = body.guardianPersonId ?? ctx.viewer.personId;
  if (person.isMinor && !linked(ctx, body.learnerId, guardianPersonId))
    throw new ApiFailure("not_found");
  if (paper) checkTripConsentFile(ctx.tenantId, trip.id, body.learnerId, body.paperFileId);
  const latest = mockDb.tripConsents
    .filter(
      (c) =>
        c.tenantId === ctx.tenantId &&
        c.tripId === trip.id &&
        c.tripVersion === trip.currentVersion &&
        c.learnerId === body.learnerId &&
        c.guardianPersonId === guardianPersonId,
    )
    .at(-1);
  if (body.decision === "withdrawn" && latest?.decision !== "given")
    throw new ApiFailure("conflict");
  const row = input(TripConsentSchema, {
    ...body,
    guardianPersonId,
    id: newId("trip-consent"),
    tenantId: ctx.tenantId,
    tripVersion: trip.currentVersion,
    at: ctx.now,
  });
  return create(mockDb.tripConsents, row, "tripConsent");
}

function pay(ctx: Context) {
  const body = input(TripPaymentInputSchema, ctx.raw);
  const trip = familyTrip(ctx, body.tripId, body.learnerId, body.method === "waived");
  const version = currentVersion(trip);
  if (
    trip.status === "cancelled" ||
    version.costPerLearner === 0 ||
    mockDb.tripPayments.some(
      (p) => p.tenantId === ctx.tenantId && p.tripId === trip.id && p.learnerId === body.learnerId,
    )
  )
    throw new ApiFailure("conflict");
  const id = newId("trip-payment");
  const learner = tenantRow(mockDb.learners, ctx.tenantId, body.learnerId);
  const wallet =
    body.method === "wallet"
      ? found(
          mockDb.wallets.find(
            (w) =>
              w.tenantId === ctx.tenantId &&
              w.holderKind === "learner" &&
              w.holderRefId === learner.roleProfileId,
          ),
        )
      : null;
  const entry = wallet
    ? prepareWalletEntry(wallet, {
        id: newId("wallet-entry"),
        tenantId: ctx.tenantId,
        walletId: wallet.id,
        kind: "purchase",
        amount: -version.costPerLearner,
        currency: version.currency,
        sourceModule: "M66",
        sourceRefId: id,
        reversesEntryId: null,
        at: ctx.now,
        recordedByStaffProfileId: null,
        clientId: null,
        deviceId: null,
      })
    : null;
  const row = input(TripPaymentSchema, {
    ...body,
    id,
    tenantId: ctx.tenantId,
    amount: version.costPerLearner,
    currency: version.currency,
    walletEntryId: entry?.id ?? null,
    waivedByStaffProfileId: body.method === "waived" ? ctx.staffId : null,
    at: ctx.now,
  });
  const result = create(mockDb.tripPayments, row, "tripPayment");
  return {
    ...result,
    apply: () => {
      if (wallet && entry) appendWalletEntry(wallet, entry);
      result.apply();
    },
  };
}

function rollScope(ctx: Context, tripId: string) {
  const trip = scopedTrip(ctx.viewer, tripId);
  if (!managedTripIds(ctx.viewer).has(tripId) && !staffedTripIds(ctx.viewer).has(tripId))
    throw new ApiFailure("not_found");
  return trip;
}

function roll(ctx: Context) {
  const body = input(TripRollCallInputSchema, ctx.raw);
  const trip = rollScope(ctx, body.tripId);
  const existing = mockDb.tripRollCalls.find(
    (r) => r.tenantId === ctx.tenantId && r.clientId === body.clientId,
  );
  if (existing) {
    rollScope(ctx, existing.tripId);
    if (existing.deviceId !== body.deviceId) throw new ApiFailure("conflict");
    return json(input(TripRollCallSchema, existing));
  }
  if (trip.status !== "running" || body.marks.some((m) => !trip.learnerIds.includes(m.learnerId)))
    throw new ApiFailure("conflict");
  const row = input(TripRollCallSchema, {
    ...body,
    id: newId("trip-roll-call"),
    tenantId: ctx.tenantId,
    takenByStaffProfileId: ctx.staffId,
  });
  return create(mockDb.tripRollCalls, row, "tripRollCall");
}

export const m66FamilyWriteHandlers = [
  writeM66("post", "/trip-consents", FAMILY, consent),
  writeM66("post", "/trip-payments", FAMILY, pay),
  writeM66("post", "/trip-roll-calls", RECORD, roll),
  ...m66FileHandlers,
];
