import { describe, expect, it } from "vitest";
import {
  EquipmentCalibrationSchema,
  LabRiskCheckSchema,
  LabSafetyLogEntrySchema,
  type EquipmentCalibration,
  type LabRiskCheck,
  type LabSafetyLogEntry,
} from "./lab-safety";

const inspection: LabSafetyLogEntry = {
  id: "log-1",
  clientId: "a6648d3e-55e6-4ca5-8251-6b354cf6d010",
  tenantId: "tenant-1",
  institutionId: "institution-1",
  roomId: "room-1",
  kind: "inspection",
  stockItemId: null,
  quantity: null,
  unit: null,
  note: null,
  loggedByStaffProfileId: "staff-1",
  occurredAt: "2026-12-07T08:00:00Z",
  createdAt: "2026-12-07T08:00:00.000Z",
};

const chemicalUse: LabSafetyLogEntry = {
  ...inspection,
  kind: "chemical_use",
  stockItemId: "stock-1",
  quantity: 2.5,
  unit: "ml",
};

describe("LabSafetyLogEntry", () => {
  it.each<LabSafetyLogEntry>([
    inspection,
    chemicalUse,
    { ...chemicalUse, kind: "chemical_disposal", quantity: 100000 },
    { ...inspection, kind: "spill", note: "Spill reported" },
    { ...inspection, kind: "incident", note: "Incident reported" },
  ])("accepts a $kind entry", (entry) => {
    expect(LabSafetyLogEntrySchema.parse(entry)).toEqual(entry);
  });

  it("trims the note", () => {
    expect(LabSafetyLogEntrySchema.parse({ ...inspection, note: "  Checked  " }).note).toBe(
      "Checked",
    );
  });

  it.each([
    ["extra key", { ...inspection, extra: true }],
    ["non-UUID client id", { ...inspection, clientId: "log-1" }],
    ["chemical use without stock", { ...inspection, kind: "chemical_use" }],
    ["chemical disposal without stock", { ...inspection, kind: "chemical_disposal" }],
    ["quantity without unit", { ...chemicalUse, unit: null }],
    ["quantity without stock", { ...chemicalUse, kind: "inspection", stockItemId: null }],
    ["stock without quantity", { ...chemicalUse, quantity: null, unit: null }],
    ["unit without quantity", { ...inspection, unit: "ml" }],
    ["zero quantity", { ...chemicalUse, quantity: 0 }],
    ["quantity above the limit", { ...chemicalUse, quantity: 100001 }],
    ["spill without note", { ...inspection, kind: "spill" }],
    ["incident with whitespace note", { ...inspection, kind: "incident", note: "  " }],
    ["early creation", { ...inspection, createdAt: "2026-12-07T07:59:59Z" }],
    ["fractionally early creation", { ...inspection, occurredAt: "2026-12-07T08:00:00.0001Z" }],
  ])("rejects %s", (_label, entry) => {
    expect(LabSafetyLogEntrySchema.safeParse(entry).success).toBe(false);
  });
});

const cleared: LabRiskCheck = {
  id: "check-1",
  tenantId: "tenant-1",
  roomId: "room-1",
  sessionLabel: "Workshop session",
  items: [
    { key: "ventilation", label: "Ventilation", result: "pass" },
    { key: "water_supply", label: "Water supply", result: "not_applicable" },
  ],
  outcome: "cleared",
  checkedByStaffProfileId: "staff-1",
  checkedAt: "2026-12-07T08:00:00.0001Z",
  blockNote: null,
  createdAt: "2026-12-07T08:00:00.00010Z",
};

const failedItem = { key: "ventilation", label: "Ventilation", result: "fail" } as const;
const blocked: LabRiskCheck = {
  ...cleared,
  items: [failedItem],
  outcome: "blocked",
  blockNote: "Ventilation check failed",
};

const thirtyItems = Array.from({ length: 30 }, (_, index) => ({
  key: `check_${index}`,
  label: `Check ${index}`,
  result: "pass",
}));

describe("LabRiskCheck", () => {
  it.each([cleared, blocked])("accepts a $outcome check", (check) => {
    expect(LabRiskCheckSchema.parse(check)).toEqual(check);
  });

  it("accepts thirty distinct items and trims labels", () => {
    const check = LabRiskCheckSchema.parse({
      ...cleared,
      sessionLabel: "  Workshop session  ",
      items: [...thirtyItems.slice(1), { key: "check_0", label: "  Check 0  ", result: "pass" }],
    });
    expect(check.sessionLabel).toBe("Workshop session");
    expect(check.items.at(-1)?.label).toBe("Check 0");
  });

  it.each([
    ["extra key", { ...cleared, extra: true }],
    ["extra item key", { ...blocked, items: [{ ...failedItem, extra: true }] }],
    ["malformed item key", { ...blocked, items: [{ ...failedItem, key: "Ventilation" }] }],
    ["duplicate item keys", { ...blocked, items: [failedItem, failedItem] }],
    ["zero items", { ...cleared, items: [] }],
    ["31 items", { ...cleared, items: [...thirtyItems, { ...failedItem, result: "pass" }] }],
    ["cleared with a failed item", { ...cleared, items: [failedItem] }],
    ["cleared with a block note", { ...cleared, blockNote: "Unexpected note" }],
    ["blocked without a failed item", { ...blocked, items: cleared.items }],
    ["blocked without a block note", { ...blocked, blockNote: null }],
    ["creation before check", { ...cleared, createdAt: "2026-12-07T08:00:00Z" }],
  ])("rejects %s", (_label, check) => {
    expect(LabRiskCheckSchema.safeParse(check).success).toBe(false);
  });
});

const calibration: EquipmentCalibration = {
  id: "calibration-1",
  tenantId: "tenant-1",
  assetId: "asset-1",
  kind: "calibration",
  performedOn: "2026-12-07",
  validUntil: "2027-12-07",
  result: "pass",
  performedBy: "Demo Calibration Lab",
  certificateFileId: "file-1",
  note: null,
  recordedByStaffProfileId: "staff-1",
  createdAt: "2026-12-07T08:00:00.0001Z",
  updatedAt: "2026-12-07T08:00:00.0002Z",
};

describe("EquipmentCalibration", () => {
  it.each<EquipmentCalibration>([
    calibration,
    { ...calibration, kind: "maintenance_certificate", result: "adjusted", note: "Adjusted" },
    { ...calibration, kind: "safety_test", result: "fail", note: "Retest required" },
  ])("accepts $result with and without a validity date", (record) => {
    expect(EquipmentCalibrationSchema.parse(record)).toEqual(record);
    const withoutValidity = { ...record, validUntil: null, certificateFileId: null };
    expect(EquipmentCalibrationSchema.parse(withoutValidity)).toEqual(withoutValidity);
  });

  it.each([
    ["extra key", { ...calibration, certificateUrl: "unexpected" }],
    ["validity on the performed date", { ...calibration, validUntil: calibration.performedOn }],
    ["validity before the performed date", { ...calibration, validUntil: "2026-12-06" }],
    ["fail without note", { ...calibration, result: "fail" }],
    ["update before creation", { ...calibration, updatedAt: "2026-12-07T08:00:00.00009Z" }],
  ])("rejects %s", (_label, record) => {
    expect(EquipmentCalibrationSchema.safeParse(record).success).toBe(false);
  });
});
