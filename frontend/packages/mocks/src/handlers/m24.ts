import {
  MeetingBookingSchema,
  MeetingSlotSchema,
  MessageThreadSchema,
  NoticeSchema,
  ThreadMessageInputSchema,
  ThreadMessageSchema,
  pageSchema,
  type MeetingBooking,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  entitled,
  failureResponse,
  familyOf,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { SYSTEM_ROLE_KEYS, roleId } from "../fixtures";
import { applyScenario, readScenario } from "../scenarios";
import { hiddenFrom } from "./live";
import { API_BASE, found, get, list, param } from "./route";

const M = { module: "M24" } as const;
export const MESSAGES_READ = "m24.messages.read";
const MESSAGES_SEND = "m24.messages.send";
export const NOTICES_READ = "m24.notices.read";
const NOTICES_PUBLISH = "m24.notices.publish";
const MEETINGS_READ = "m24.meetings.read";
const MEETINGS_MANAGE = "m24.meetings.manage";

const receipts = new Map<string, string>();

export function viewerThreads(viewer: Viewer) {
  const hidden = hiddenFrom(viewer);
  return ofTenant(mockDb.messageThreads, viewer.tenantId).filter(
    (thread) =>
      thread.participantPersonIds.includes(viewer.personId) && !hidden.has(thread.institutionId),
  );
}

function familyClassGroups(viewer: Viewer) {
  const people = familyOf(viewer);
  const learnerIds = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((learner) => people.has(learner.personId))
      .map((learner) => learner.id),
  );
  return new Set(
    ofTenant(mockDb.enrolments, viewer.tenantId)
      .filter((row) => row.status === "active" && learnerIds.has(row.learnerId))
      .map((row) => row.classGroupId),
  );
}

export function viewerNotices(viewer: Viewer, now: Date) {
  const { tenantId, userId, personId, permissions } = viewer;
  const notices = ofTenant(mockDb.notices, tenantId);
  if (permissions.has(NOTICES_PUBLISH)) return notices;

  const roleIds = new Set(
    ofTenant(mockDb.roleAssignments, tenantId)
      .filter((assignment) => assignment.userId === userId)
      .map((assignment) => assignment.roleId),
  );
  const roleKeys = new Set<string>();
  for (const role of ofTenant(mockDb.roles, tenantId)) {
    if (!roleIds.has(role.id)) continue;
    if ("key" in role && typeof role.key === "string") {
      roleKeys.add(role.key);
    }
    const systemKey = SYSTEM_ROLE_KEYS.find((key) => role.id === roleId(tenantId, key));
    if (role.system && systemKey) roleKeys.add(systemKey);
  }
  const classGroups = familyClassGroups(viewer);
  const hidden = hiddenFrom(viewer);
  return notices.filter(({ institutionId, status, publishAt, expiresAt, audience }) => {
    if (
      hidden.has(institutionId) ||
      status !== "published" ||
      Date.parse(publishAt) > now.getTime() ||
      (expiresAt !== null && Date.parse(expiresAt) <= now.getTime())
    ) {
      return false;
    }
    switch (audience.kind) {
      case "everyone":
        return true;
      case "class_groups":
        return audience.ids.some((id) => classGroups.has(id));
      case "roles":
        return audience.ids.some((id) => roleKeys.has(id));
      case "people":
        return audience.ids.includes(personId);
    }
  });
}

/** Meetings to come, the next one first, then those that were, the last one first. */
function inOrder(bookings: readonly MeetingBooking[], today: string) {
  const slots = new Map(mockDb.meetingSlots.map((row) => [row.id, row]));
  const when = (row: MeetingBooking) => {
    const slot = slots.get(row.slotId);
    return slot ? `${slot.date} ${slot.start}` : "";
  };
  return [...bookings].sort((a, b) => {
    const [x, y] = [when(a), when(b)];
    if (x >= today !== y >= today) return x >= today ? -1 : 1;
    return (x >= today ? x.localeCompare(y) : y.localeCompare(x)) || a.id.localeCompare(b.id);
  });
}

export const m24Handlers = [
  get("/message-threads", { ...M, permission: MESSAGES_READ }, (ctx) =>
    list(ctx, viewerThreads(ctx.viewer), pageSchema(MessageThreadSchema)),
  ),
  get("/message-threads/:id/messages", { ...M, permission: MESSAGES_READ }, (ctx) => {
    const thread = found(viewerThreads(ctx.viewer).find((row) => row.id === ctx.params["id"]));
    const messages = ofTenant(mockDb.threadMessages, ctx.viewer.tenantId).filter(
      (row) => row.threadId === thread.id,
    );
    return list(ctx, messages, pageSchema(ThreadMessageSchema));
  }),
  http.post(`*${API_BASE}/message-threads/:id/messages`, async ({ request, params }) => {
    const early = await applyScenario(readScenario(request));
    if (early) return early;
    try {
      const viewer = readViewer(request);
      const { tenantId, personId } = viewer;
      if (!entitled(tenantId, "M24")) throw new ApiFailure("module_disabled");
      if (!viewer.permissions.has(MESSAGES_SEND)) throw new ApiFailure("forbidden");
      const thread = found(viewerThreads(viewer).find((row) => row.id === params["id"]));
      const key = request.headers.get("Idempotency-Key");
      const receipt = key ? JSON.stringify([tenantId, key]) : null;
      const raw: unknown = await request.json().catch(() => undefined);
      // No await between looking up the receipt and appending the message.
      const previousId = receipt && receipts.get(receipt);
      if (previousId) {
        const previous = mockDb.threadMessages.find(
          (row) => row.id === previousId && row.tenantId === tenantId && row.threadId === thread.id,
        );
        if (previous) return HttpResponse.json(previous, { status: 201 });
      }
      if (thread.archived) {
        throw new ApiFailure("conflict", [{ path: "archived", message: "Thread is archived" }]);
      }
      const parsed = ThreadMessageInputSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ApiFailure(
          "invalid_request",
          parsed.error.issues.map((issue) => ({
            path: String(issue.path[0] ?? "body"),
            message: "Invalid message body",
          })),
        );
      }
      const sentAt = new Date().toISOString();
      const message = ThreadMessageSchema.parse({
        id: crypto.randomUUID(),
        tenantId,
        threadId: thread.id,
        senderPersonId: personId,
        body: parsed.data.body,
        attachmentIds: [],
        sentAt,
        editedAt: null,
        readByPersonIds: [personId],
        deviceId: null,
      });
      mockDb.threadMessages.push(message);
      thread.lastMessageAt = sentAt;
      if (Date.parse(sentAt) >= Date.parse(thread.updatedAt)) {
        thread.updatedAt = sentAt;
      }
      if (receipt) receipts.set(receipt, message.id);
      return HttpResponse.json(message, { status: 201 });
    } catch (error) {
      if (error instanceof ApiFailure) return failureResponse(error);
      throw error;
    }
  }),
  get("/notices", { ...M, permission: NOTICES_READ }, (ctx) =>
    list(ctx, viewerNotices(ctx.viewer, new Date()), pageSchema(NoticeSchema)),
  ),
  get("/meeting-slots", { ...M, permission: MEETINGS_READ }, (ctx) => {
    const { tenantId } = ctx.viewer;
    const staffProfileId = param(ctx.url, "staffProfileId");
    if (staffProfileId !== null) {
      found(
        ofTenant(mockDb.roleProfiles, tenantId).find(
          (row) => row.kind === "staff" && row.id === staffProfileId,
        ),
      );
    }
    const slotIds = param(ctx.url, "slotIds")?.split(",");
    const slots = ofTenant(mockDb.meetingSlots, tenantId).filter(
      (row) =>
        (staffProfileId === null || row.staffProfileId === staffProfileId) &&
        (slotIds === undefined || slotIds.includes(row.id)),
    );
    return list(ctx, slots, pageSchema(MeetingSlotSchema));
  }),
  get("/meeting-bookings", { ...M, permission: MEETINGS_READ }, (ctx) => {
    const { tenantId, personId, permissions } = ctx.viewer;
    const bookings = inOrder(ofTenant(mockDb.meetingBookings, tenantId), tenantDate(tenantId));
    if (permissions.has(MEETINGS_MANAGE)) {
      return list(ctx, bookings, pageSchema(MeetingBookingSchema));
    }

    const profiles = ofTenant(mockDb.roleProfiles, tenantId).filter(
      (row) => row.personId === personId,
    );
    const isGuardian = profiles.some((row) => row.kind === "guardian");
    const staffIds = new Set(profiles.filter((row) => row.kind === "staff").map((row) => row.id));
    const slotIds = new Set(
      ofTenant(mockDb.meetingSlots, tenantId)
        .filter((row) => staffIds.has(row.staffProfileId))
        .map((row) => row.id),
    );
    const ownBooking = (row: { guardianPersonId: string }) =>
      isGuardian && row.guardianPersonId === personId;
    const visible = bookings
      .filter((row) => ownBooking(row) || slotIds.has(row.slotId))
      .map((row) => (ownBooking(row) ? row : { ...row, note: null }));
    return list(ctx, visible, pageSchema(MeetingBookingSchema));
  }),
];
