import { describe, expect, it } from "vitest";
import {
  GateLogEntryInputSchema,
  GateLogEntrySchema,
  GateRestrictionCreateInputSchema,
  GateRestrictionEndInputSchema,
  GateRestrictionSchema,
  VisitorCheckInInputSchema,
  VisitorDenyInputSchema,
  VisitorPassCreateInputSchema,
  VisitorPassSchema,
  type GateLogEntry,
  type GateRestriction,
  type VisitorPass,
} from "./visitors";

const contractor: VisitorPass = {
  id: "vp-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  visitorName: "Ravi Kumar",
  visitorPhone: "+919800000001",
  organisation: "Bright Electricals",
  kind: "contractor",
  purpose: "Repair the science block wiring",
  hostStaffProfileId: "sp-1",
  expectedFrom: "2026-12-18T04:00:00Z",
  expectedTo: "2026-12-18T10:00:00Z",
  status: "pre_registered",
  idDocumentKind: null,
  idDocumentLast4: null,
  photoFileId: null,
  badgeNumber: null,
  checkedInAt: null,
  checkedOutAt: null,
  deniedReason: null,
  deniedAt: null,
  createdByStaffProfileId: "sp-2",
  createdAt: "2026-12-17T09:00:00Z",
  updatedAt: "2026-12-17T09:00:00Z",
};

const guardianVisit: VisitorPass = {
  ...contractor,
  id: "vp-2",
  visitorName: "Lakshmi Murugan",
  organisation: null,
  kind: "guardian_visit",
  purpose: "Meet the class teacher",
  status: "checked_out",
  idDocumentKind: "national_id",
  idDocumentLast4: "4821",
  photoFileId: "file_visitor-2.jpg",
  badgeNumber: "V-017",
  checkedInAt: "2026-12-18T05:00:00Z",
  checkedOutAt: "2026-12-18T05:40:00Z",
  updatedAt: "2026-12-18T05:40:00Z",
};

const deniedDelivery: VisitorPass = {
  ...contractor,
  id: "vp-3",
  kind: "delivery",
  purpose: "Parcel",
  status: "denied",
  deniedReason: "No booking and no host on campus",
  deniedAt: "2026-12-17T09:00:00Z",
};

const learnerIn: GateLogEntry = {
  id: "gl-1",
  tenantId: "ten-ax",
  campusId: "cmp-1",
  gateId: "gate-main",
  at: "2026-12-18T02:50:00Z",
  direction: "in",
  subjectKind: "learner",
  subjectRefId: "rp-learner-1",
  vehiclePlate: null,
  method: "card",
  correctsEntryId: null,
  clientId: "6f1c2a8e-3b4d-4e5f-8a9b-0c1d2e3f4a5b",
  deviceId: "dev-gate-1",
  recordedByStaffProfileId: "sp-3",
};

const vehicleOut: GateLogEntry = {
  ...learnerIn,
  id: "gl-2",
  direction: "out",
  subjectKind: "vehicle",
  subjectRefId: null,
  vehiclePlate: "TN 09 AB 1234",
  method: "manual",
  clientId: "7a2d3b9f-4c5e-4f60-9bac-1d2e3f4a5b6c",
};

const custodyLimit: GateRestriction = {
  id: "gr-1",
  tenantId: "ten-ax",
  kind: "custody_limit",
  subjectName: "Named parent",
  learnerId: "lrn-1",
  note: "Court order: supervised contact only",
  activeFrom: "2026-09-01",
  activeTo: "2027-08-31",
  createdByStaffProfileId: "sp-2",
  createdAt: "2026-09-01T03:00:00Z",
};

describe("VisitorPassSchema", () => {
  it.each([contractor, guardianVisit, deniedDelivery])("accepts $kind ($status)", (pass) => {
    expect(VisitorPassSchema.parse(pass)).toEqual(pass);
  });

  it.each<[string, Record<string, unknown>]>([
    ["extra keys", { ...contractor, nationalId: "123456789012" }],
    ["a 12-digit id number", { ...guardianVisit, idDocumentLast4: "123456789012" }],
    ["kind without last four", { ...guardianVisit, idDocumentLast4: null }],
    ["a pass of 8 days", { ...contractor, expectedTo: "2026-12-26T04:00:00Z" }],
    ["expectedTo before expectedFrom", { ...contractor, expectedTo: "2026-12-18T03:00:00Z" }],
    ["checked out without check-in", { ...guardianVisit, checkedInAt: null }],
    ["check-out before check-in", { ...guardianVisit, checkedOutAt: "2026-12-18T04:59:00Z" }],
    ["checked in with a check-out time", { ...guardianVisit, status: "checked_in" }],
    ["denied without reason", { ...deniedDelivery, deniedReason: null }],
    ["a reason when not denied", { ...contractor, deniedReason: "No" }],
    ["a time of refusal when not denied", { ...contractor, deniedAt: contractor.createdAt }],
    ["a file URL as photo id", { ...guardianVisit, photoFileId: "https://x.test/a.jpg" }],
    ["updatedAt before createdAt", { ...contractor, updatedAt: "2026-12-17T08:59:00Z" }],
  ])("rejects %s", (_label, pass) => {
    expect(VisitorPassSchema.safeParse(pass).success).toBe(false);
  });
});

describe("GateLogEntrySchema", () => {
  it("accepts a learner by card, a vehicle by plate and a correction", () => {
    const correction = { ...learnerIn, id: "gl-3", direction: "out", correctsEntryId: "gl-1" };
    for (const entry of [learnerIn, vehicleOut, correction]) {
      expect(GateLogEntrySchema.parse(entry)).toEqual(entry);
    }
  });

  it.each<[string, Record<string, unknown>]>([
    ["extra keys", { ...learnerIn, lat: 13.08 }],
    ["a vehicle without plate", { ...vehicleOut, vehiclePlate: null }],
    ["a vehicle with a subject id", { ...vehicleOut, subjectRefId: "rp-1" }],
    ["a learner without subject id", { ...learnerIn, subjectRefId: null }],
    ["a learner with a plate", { ...learnerIn, vehiclePlate: "TN09AB1234" }],
    ["a lowercase plate", { ...vehicleOut, vehiclePlate: "tn 09 ab 1234" }],
    ["an entry correcting itself", { ...learnerIn, correctsEntryId: "gl-1" }],
    ["a non-uuid clientId", { ...learnerIn, clientId: "local-1" }],
  ])("rejects %s", (_label, entry) => {
    expect(GateLogEntrySchema.safeParse(entry).success).toBe(false);
  });
});

describe("GateRestrictionSchema", () => {
  it("accepts a custody limit and an open-ended deny entry", () => {
    const denyEntry = {
      ...custodyLimit,
      id: "gr-2",
      kind: "deny_entry",
      learnerId: null,
      activeTo: null,
    };
    for (const restriction of [custodyLimit, denyEntry]) {
      expect(GateRestrictionSchema.parse(restriction)).toEqual(restriction);
    }
  });

  it.each<[string, Record<string, unknown>]>([
    ["extra keys", { ...custodyLimit, courtOrderNumber: "X1" }],
    [
      "a learner restriction without learnerId",
      { ...custodyLimit, kind: "pickup_blocked", learnerId: null },
    ],
    ["a deny entry with a learner", { ...custodyLimit, kind: "deny_entry" }],
    ["activeTo before activeFrom", { ...custodyLimit, activeTo: "2026-08-31" }],
    ["an empty note", { ...custodyLimit, note: "  " }],
  ])("rejects %s", (_label, restriction) => {
    expect(GateRestrictionSchema.safeParse(restriction).success).toBe(false);
  });
});

describe("M60 write inputs", () => {
  it("shares the pass window rules and rejects server-owned fields", () => {
    const pass = {
      campusId: contractor.campusId,
      visitorName: contractor.visitorName,
      visitorPhone: contractor.visitorPhone,
      organisation: contractor.organisation,
      kind: contractor.kind,
      purpose: contractor.purpose,
      hostStaffProfileId: contractor.hostStaffProfileId,
      expectedFrom: contractor.expectedFrom,
      expectedTo: "2026-12-25T04:00:00Z",
    };
    expect(VisitorPassCreateInputSchema.parse(pass)).toEqual(pass);
    for (const expectedTo of [pass.expectedFrom, "2026-12-25T04:00:01Z"]) {
      expect(VisitorPassCreateInputSchema.safeParse({ ...pass, expectedTo }).success).toBe(false);
    }
    expect(VisitorPassCreateInputSchema.safeParse({ ...pass, status: "checked_in" }).success).toBe(
      false,
    );
  });

  it("accepts a complete document pair or no document, and trims a denial reason", () => {
    const checkIn = { idDocumentKind: "passport", idDocumentLast4: "4K2P", badgeNumber: null };
    expect(VisitorCheckInInputSchema.parse(checkIn)).toEqual(checkIn);
    expect(
      VisitorCheckInInputSchema.parse({ ...checkIn, idDocumentKind: null, idDocumentLast4: null }),
    ).toEqual({
      idDocumentKind: null,
      idDocumentLast4: null,
      badgeNumber: null,
    });
    for (const idDocumentLast4 of [null, "4K2P9"]) {
      expect(VisitorCheckInInputSchema.safeParse({ ...checkIn, idDocumentLast4 }).success).toBe(
        false,
      );
    }
    expect(VisitorDenyInputSchema.parse({ reason: "  No appointment " })).toEqual({
      reason: "No appointment",
    });
    expect(VisitorDenyInputSchema.safeParse({ reason: " " }).success).toBe(false);
  });

  it("validates the gate subject and restriction rules on client-supplied fields", () => {
    const {
      campusId,
      gateId,
      at,
      direction,
      subjectKind,
      subjectRefId,
      vehiclePlate,
      method,
      correctsEntryId,
      clientId,
      deviceId,
    } = vehicleOut;
    const entry = {
      campusId,
      gateId,
      at,
      direction,
      subjectKind,
      subjectRefId,
      vehiclePlate,
      method,
      correctsEntryId,
      clientId,
      deviceId,
    };
    expect(GateLogEntryInputSchema.parse(entry)).toEqual(entry);
    expect(GateLogEntryInputSchema.safeParse({ ...entry, vehiclePlate: null }).success).toBe(false);
    const { kind, subjectName, learnerId, note, activeFrom, activeTo } = custodyLimit;
    const restriction = { kind, subjectName, learnerId, note, activeFrom, activeTo };
    expect(GateRestrictionCreateInputSchema.parse(restriction)).toEqual(restriction);
    expect(
      GateRestrictionCreateInputSchema.safeParse({ ...restriction, learnerId: null }).success,
    ).toBe(false);
    expect(GateRestrictionEndInputSchema.parse({ activeTo })).toEqual({ activeTo });
    expect(GateRestrictionEndInputSchema.safeParse({ activeTo: null }).success).toBe(false);
  });
});
