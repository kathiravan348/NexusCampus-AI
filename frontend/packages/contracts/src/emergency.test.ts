import { describe, expect, it } from "vitest";
import {
  CrisisLogEntryInputSchema,
  CrisisLogEntrySchema,
  EmergencyAiDecisionInputSchema,
  EmergencyAiDraftSchema,
  EmergencyBroadcastInputSchema,
  EmergencyBroadcastSchema,
  EmergencyEventSchema,
  EmergencyStartInputSchema,
  EmergencyFinishInputSchema,
  MusterEntryInputSchema,
  MusterEntrySchema,
  ReunificationInputSchema,
  ReunificationSchema,
  type EmergencyAiDraft,
  type EmergencyBroadcast,
  type EmergencyEvent,
  type MusterEntry,
  type Reunification,
} from "./emergency";

const fireDrill: EmergencyEvent = {
  id: "em-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  kind: "fire",
  mode: "drill",
  title: "Term 2 fire drill",
  status: "ended",
  startedAt: "2026-12-18T05:00:00Z",
  endedAt: "2026-12-18T05:12:00Z",
  startedByStaffProfileId: "sp-1",
  createdAt: "2026-12-18T05:00:00Z",
  updatedAt: "2026-12-18T05:12:00Z",
};

const lockdown: EmergencyEvent = {
  ...fireDrill,
  id: "em-2",
  campusId: null,
  kind: "lockdown",
  mode: "real",
  title: "Lockdown",
  status: "active",
  endedAt: null,
  updatedAt: "2026-12-18T05:00:00Z",
};

const broadcast: EmergencyBroadcast = {
  id: "eb-1",
  tenantId: "ten-ax",
  eventId: "em-2",
  channels: ["sms", "push"],
  audiences: ["guardians"],
  message: "The school is in lockdown. All learners are safe indoors. Do not come to the gate.",
  aiDraftId: "ad-2",
  sentAt: "2026-12-18T05:03:00Z",
  sentByStaffProfileId: "sp-1",
  queued: 0,
  delivered: 412,
  failed: 3,
};

const missing: MusterEntry = {
  id: "mu-1",
  tenantId: "ten-ax",
  eventId: "em-1",
  personKind: "learner",
  personRefId: "rp-learner-1",
  status: "missing",
  assemblyPoint: "Field B",
  at: "2026-12-18T05:04:00Z",
  clientId: "1b2c3d4e-5f60-4a7b-8c9d-0e1f2a3b4c5d",
  deviceId: "dev-tab-7",
  recordedByStaffProfileId: "sp-3",
};

const reunion: Reunification = {
  id: "ru-1",
  tenantId: "ten-ax",
  eventId: "em-2",
  learnerId: "lrn-1",
  collectorKind: "guardian",
  collectorRefId: "gdn-1",
  verification: "photo_id",
  releasedAt: "2026-12-18T07:30:00Z",
  clientId: "2c3d4e5f-6071-4b8c-9dae-1f2a3b4c5d6e",
  deviceId: null,
  recordedByStaffProfileId: "sp-4",
};

const checklist: EmergencyAiDraft = {
  id: "ad-1",
  tenantId: "ten-ax",
  eventId: null,
  kind: "drill_checklist",
  aiGenerated: true,
  text: "1. Sound the alarm. 2. Sweep each floor. 3. Take the muster roll at Field B.",
  reasons: ["Built from the campus floor plan and last term's drill log"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-17T09:00:00Z",
};

describe("EmergencyEventSchema", () => {
  it.each([fireDrill, lockdown])("accepts a $mode $kind ($status)", (event) => {
    expect(EmergencyEventSchema.parse(event)).toEqual(event);
  });

  it.each<[string, Record<string, unknown>]>([
    ["extra keys", { ...fireDrill, severity: 3 }],
    ["ended without endedAt", { ...fireDrill, endedAt: null }],
    ["active with endedAt", { ...lockdown, endedAt: "2026-12-18T06:00:00Z" }],
    ["endedAt before startedAt", { ...fireDrill, endedAt: "2026-12-18T04:59:00Z" }],
    ["updatedAt before createdAt", { ...fireDrill, updatedAt: "2026-12-18T04:00:00Z" }],
  ])("rejects %s", (_label, event) => {
    expect(EmergencyEventSchema.safeParse(event).success).toBe(false);
  });
});

describe("EmergencyBroadcastSchema", () => {
  it("accepts an SMS + push broadcast to guardians from a draft", () => {
    expect(EmergencyBroadcastSchema.parse(broadcast)).toEqual(broadcast);
  });

  it.each<[string, Record<string, unknown>]>([
    ["duplicate channels", { ...broadcast, channels: ["sms", "sms"] }],
    ["no audience", { ...broadcast, audiences: [] }],
    ["a negative count", { ...broadcast, failed: -1 }],
    ["an empty message", { ...broadcast, message: " " }],
  ])("rejects %s", (_label, value) => {
    expect(EmergencyBroadcastSchema.safeParse(value).success).toBe(false);
  });
});

describe("MusterEntrySchema and ReunificationSchema", () => {
  it("accepts a learner missing then safe, and a guardian reunification by photo id", () => {
    const safe = { ...missing, id: "mu-2", status: "safe", at: "2026-12-18T05:06:00Z" };
    for (const entry of [missing, safe]) expect(MusterEntrySchema.parse(entry)).toEqual(entry);
    expect(ReunificationSchema.parse(reunion)).toEqual(reunion);
    const staffCollector = { ...reunion, collectorKind: "staff", collectorRefId: null };
    expect(ReunificationSchema.parse(staffCollector)).toEqual(staffCollector);
  });

  it.each<[string, Record<string, unknown>]>([
    ["free-text injury notes", { ...missing, injuryNote: "cut knee" }],
    ["a non-uuid clientId", { ...missing, clientId: "local-1" }],
  ])("rejects a muster entry with %s", (_label, entry) => {
    expect(MusterEntrySchema.safeParse(entry).success).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    [
      "an authorised person without ref",
      { ...reunion, collectorKind: "authorised_person", collectorRefId: null },
    ],
    ["staff with a ref", { ...reunion, collectorKind: "staff" }],
  ])("rejects a reunification with %s", (_label, value) => {
    expect(ReunificationSchema.safeParse(value).success).toBe(false);
  });
});

describe("CrisisLogEntrySchema", () => {
  it("accepts a decision and rejects an empty one", () => {
    const decision = {
      id: "cl-1",
      tenantId: "ten-ax",
      eventId: "em-2",
      kind: "decision",
      text: "Keep all learners indoors until police clear the perimeter.",
      at: "2026-12-18T05:02:00Z",
      authorStaffProfileId: "sp-1",
    };
    expect(CrisisLogEntrySchema.parse(decision)).toEqual(decision);
    expect(CrisisLogEntrySchema.safeParse({ ...decision, text: "" }).success).toBe(false);
  });
});

describe("EmergencyAiDraftSchema", () => {
  it("accepts a pending checklist and an accepted message", () => {
    const accepted = {
      ...checklist,
      id: "ad-2",
      eventId: "em-2",
      kind: "broadcast_message",
      decision: "accepted",
      decidedByStaffProfileId: "sp-1",
      decidedAt: "2026-12-18T05:02:30Z",
      createdAt: "2026-12-18T05:01:00Z",
    };
    for (const draft of [checklist, accepted])
      expect(EmergencyAiDraftSchema.parse(draft)).toEqual(draft);
  });

  it.each<[string, Record<string, unknown>]>([
    ["a pending draft with a decider", { ...checklist, decidedByStaffProfileId: "sp-1" }],
    [
      "accepted without a decider",
      { ...checklist, decision: "accepted", decidedAt: "2026-12-17T09:05:00Z" },
    ],
    ["6 reasons", { ...checklist, reasons: ["a", "b", "c", "d", "e", "f"] }],
    ["no reasons", { ...checklist, reasons: [] }],
    ["aiGenerated false", { ...checklist, aiGenerated: false }],
  ])("rejects %s", (_label, draft) => {
    expect(EmergencyAiDraftSchema.safeParse(draft).success).toBe(false);
  });
});

describe("M85 write inputs", () => {
  it("accepts only client fields and preserves the broadcast list and text rules", () => {
    const { campusId, kind, mode, title } = fireDrill;
    const start = { campusId, kind, mode, title, clientId: missing.clientId, deviceId: null };
    expect(EmergencyStartInputSchema.safeParse({ ...start, clientId: "bad" }).success).toBe(false);
    expect(EmergencyFinishInputSchema.safeParse({ clientId: "bad", deviceId: null }).success).toBe(
      false,
    );
    expect(EmergencyStartInputSchema.parse(start)).toEqual(start);
    expect(EmergencyStartInputSchema.safeParse({ ...start, status: "active" }).success).toBe(false);

    const { eventId, channels, audiences, message, aiDraftId } = broadcast;
    const send = { eventId, channels, audiences, message, aiDraftId };
    expect(EmergencyBroadcastInputSchema.parse(send)).toEqual(send);
    for (const invalid of [{ channels: ["sms", "sms"] }, { audiences: [] }, { message: " " }]) {
      expect(EmergencyBroadcastInputSchema.safeParse({ ...send, ...invalid }).success).toBe(false);
    }
    const log = { eventId, kind: "decision", text: "  Muster complete.  " };
    expect(CrisisLogEntryInputSchema.parse(log).text).toBe("Muster complete.");
    const spoofed = CrisisLogEntryInputSchema.safeParse({ ...log, authorStaffProfileId: "sp-1" });
    expect(spoofed.success).toBe(false);
  });

  it("requires nonempty edited text and allows text only on edits", () => {
    const edit = EmergencyAiDecisionInputSchema.parse({ decision: "edited", text: "  Revised.  " });
    expect(edit).toEqual({ decision: "edited", text: "Revised." });
    for (const invalid of [
      { decision: "edited" },
      { decision: "edited", text: " " },
      { decision: "edited", text: "x".repeat(2001) },
      { decision: "accepted", text: null },
      { decision: "rejected", text: "Extra" },
      { decision: "pending" },
    ]) {
      expect(EmergencyAiDecisionInputSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("retains offline ids and collector validation and rejects supplied actors", () => {
    const mark = MusterEntryInputSchema.parse({
      clientId: missing.clientId,
      eventId: missing.eventId,
      personKind: missing.personKind,
      personRefId: missing.personRefId,
      status: missing.status,
      assemblyPoint: missing.assemblyPoint,
      at: missing.at,
      deviceId: missing.deviceId,
    });
    const spoofed = MusterEntryInputSchema.safeParse({ ...mark, recordedByStaffProfileId: "sp-3" });
    expect(spoofed.success).toBe(false);
    const release = ReunificationInputSchema.parse({
      clientId: reunion.clientId,
      eventId: reunion.eventId,
      learnerId: reunion.learnerId,
      collectorKind: reunion.collectorKind,
      collectorRefId: reunion.collectorRefId,
      verification: reunion.verification,
      releasedAt: reunion.releasedAt,
      deviceId: reunion.deviceId,
    });
    const missingCollector = ReunificationInputSchema.safeParse({
      ...release,
      collectorRefId: null,
    });
    expect(missingCollector.success).toBe(false);
  });
});
