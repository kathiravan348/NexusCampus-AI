import {
  CampusEventSchema, ClubSchema, ClubMembershipSchema, EventRegistrationSchema, HousePointSchema, EventPlanDraftSchema,
  type CampusEventInput, type CampusEventPatch, type ClubInput, type ClubPatch, type ClubMembershipInput,
  type EventRegistrationInput, type EventRegistration, type HousePointInput, type EventPlanDecisionInput, type DoorCheckInInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { z } from "zod";
import type { Parser } from "../client";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import { useServices } from "../query";

const registrationResponse = z.strictObject(EventRegistrationSchema.shape).superRefine((row, ctx) => {
  const result = EventRegistrationSchema.safeParse(row);
  if (result.success) return;
  for (const issue of result.error.issues) {
    if (issue.path[0] === "providerReference" && row.providerReference === null) continue;
    ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
  }
});
const events = (s: KeyScope) => queryKeys.m64.campusEvents(s, null).slice(0, -1);
const clubs = (s: KeyScope) => queryKeys.m64.clubs(s, null).slice(0, -1);
const members = (s: KeyScope) => queryKeys.m64.clubMemberships(s, null).slice(0, -1);
const registrations = (s: KeyScope) => queryKeys.m64.eventRegistrations(s, null).slice(0, -1);
const points = (s: KeyScope) => queryKeys.m64.housePoints(s, null).slice(0, -1);
const plans = (s: KeyScope) => queryKeys.m64.eventPlanDrafts(s, null).slice(0, -1);
const wallets = (s: KeyScope) => queryKeys.m56.wallets(s, null).slice(0, -2);

function useOnlineWrite<T, R>(
  method: "POST" | "PATCH",
  request: (vars: T) => { path: string; body?: unknown },
  schema: Parser<R>,
  prefixes: ((scope: KeyScope) => QueryKey)[],
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: T) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false)
        throw new Error("Connect to save");
      const { path, body } = request(vars);
      const result = await client.send(method, path, body, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await Promise.all(
        prefixes.map((prefix) => qc.invalidateQueries({ queryKey: prefix(scope) })),
      );
      return result;
    },
  });
}

export function useCreateEvent() {
  return useOnlineWrite("POST", (input: CampusEventInput) => ({ path: "/campus-events", body: input }), CampusEventSchema, [events]);
}
export function useUpdateEvent() {
  return useOnlineWrite("PATCH", ({ eventId, input }: { eventId: string; input: CampusEventPatch }) => ({ path: `/campus-events/${encodeURIComponent(eventId)}`, body: input }), CampusEventSchema, [events]);
}
export function useCreateClub() {
  return useOnlineWrite("POST", (input: ClubInput) => ({ path: "/clubs", body: input }), ClubSchema, [clubs]);
}
export function useUpdateClub() {
  return useOnlineWrite("PATCH", ({ clubId, input }: { clubId: string; input: ClubPatch }) => ({ path: `/clubs/${encodeURIComponent(clubId)}`, body: input }), ClubSchema, [clubs]);
}
export function useAddClubMember() {
  return useOnlineWrite("POST", (input: ClubMembershipInput) => ({ path: "/club-memberships", body: input }), ClubMembershipSchema, [members]);
}
export function useLeaveClub() {
  return useOnlineWrite("POST", ({ membershipId }: { membershipId: string }) => ({ path: `/club-memberships/${encodeURIComponent(membershipId)}/leave` }), ClubMembershipSchema, [members]);
}
export function useRegisterForEvent() {
  return useOnlineWrite("POST", (input: EventRegistrationInput) => ({ path: "/event-registrations", body: input }), registrationResponse, [registrations, events, wallets]);
}
export function useCancelRegistration() {
  return useOnlineWrite("POST", ({ registrationId }: { registrationId: string }) => ({ path: `/event-registrations/${encodeURIComponent(registrationId)}/cancel` }), registrationResponse, [registrations, events, wallets]);
}
export function useAwardHousePoints() {
  return useOnlineWrite("POST", (input: HousePointInput) => ({ path: "/house-points", body: input }), HousePointSchema, [points]);
}
export function useDecideEventPlan() {
  return useOnlineWrite("POST", ({ draftId, input }: { draftId: string; input: EventPlanDecisionInput }) => ({ path: `/event-plan-drafts/${encodeURIComponent(draftId)}/decide`, body: input }), EventPlanDraftSchema, [plans]);
}
export function useCheckInAttendee() {
  const { scope } = useServices();
  const qc = useQueryClient();
  return useOutboxMutation<{ registrationId: string; input: DoorCheckInInput }, EventRegistration>({
    moduleId: "M64",
    operation: "event.checkin",
    mergeRule: "append-only",
    send: async (client, { registrationId, input }, key) => {
      const result = await client.send("POST", `/event-registrations/${encodeURIComponent(registrationId)}/check-in`, input, registrationResponse, { headers: idempotencyHeaders(key) });
      if (scope) await qc.invalidateQueries({ queryKey: registrations(scope) });
      return result;
    },
  });
}
