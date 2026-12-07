import type {
  EquipmentCalibration,
  LabRiskCheck,
  LabRiskItem,
  LabSafetyLogEntry,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { ROOM } from "./ids-stage3";
import {
  EQUIPMENT_CALIBRATION as EC,
  FACILITY_FILE as FF,
  LAB_RISK_CHECK as RC,
  LAB_SAFETY_LOG as SL,
  LAB_SAFETY_LOG_CLIENT as SLC,
} from "./ids-stage5-facilities";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { ASSET, STOCK_ITEM } from "./ids-stage5-stock";
import { ASSETS } from "./inventory";
import { ROOMS } from "./ops-timetable";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffId(employmentId: string): string {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing employment ${employmentId}`);
  return row.staffProfileId;
}

function roomInfo(roomId: string) {
  const room = ROOMS.find((candidate) => candidate.id === roomId);
  if (!room) throw new Error(`Missing room ${roomId}`);
  return room;
}

function assetTenant(assetId: string): string {
  const asset = ASSETS.find((candidate) => candidate.id === assetId);
  if (!asset) throw new Error(`Missing asset ${assetId}`);
  return asset.tenantId;
}

type LogExtras = Partial<Pick<LabSafetyLogEntry, "stockItemId" | "quantity" | "unit" | "note">>;

function safetyLog(
  key: keyof typeof SL,
  roomId: string,
  kind: LabSafetyLogEntry["kind"],
  employmentId: string,
  occurredAt: string,
  extras: LogExtras = {},
): LabSafetyLogEntry {
  const room = roomInfo(roomId);
  return {
    id: SL[key],
    clientId: SLC[key],
    tenantId: room.tenantId,
    institutionId: room.institutionId,
    roomId,
    kind,
    stockItemId: null,
    quantity: null,
    unit: null,
    note: null,
    loggedByStaffProfileId: staffId(employmentId),
    occurredAt,
    createdAt: occurredAt,
    ...extras,
  };
}

export const LAB_SAFETY_LOG_ENTRIES: readonly LabSafetyLogEntry[] = [
  safetyLog("rvSpill", ROOM.rvNorth[1], "spill", STAFF.rvAmira, "2026-11-04T10:15:00Z", {
    note: "Minor saline solution spill near bench 3 cleared with absorbent pads.",
  }),
  safetyLog("rvInspection", ROOM.rvNorth[1], "inspection", STAFF.rvTom, "2026-11-06T08:30:00Z", {
    note: "Weekly fume hood airflow, eyewash and fire blanket inspection passed.",
  }),
  safetyLog("nbCleanerUseMl", ROOM.nb[1], "chemical_use", STAFF.nbElena, "2026-11-03T14:00:00Z", {
    stockItemId: STOCK_ITEM.nbCleaner,
    quantity: 250,
    unit: "ml",
    note: "Prepared diluted glassware detergent bath for lab cleanup.",
  }),
  safetyLog(
    "nbCleanerDisposalL",
    ROOM.nb[1],
    "chemical_disposal",
    STAFF.nbElena,
    "2026-11-05T16:30:00Z",
    {
      stockItemId: STOCK_ITEM.nbCleaner,
      quantity: 1.5,
      unit: "l",
      note: "Neutralised and logged spent detergent rinse into waste carboy.",
    },
  ),
  safetyLog("nbClayUseG", ROOM.nb[1], "chemical_use", STAFF.nbMarcus, "2026-11-06T15:00:00Z", {
    stockItemId: STOCK_ITEM.nbClay,
    quantity: 500,
    unit: "g",
    note: "Portioned sample material for materials density practical.",
  }),
  safetyLog(
    "nbClayDisposalKg",
    ROOM.nb[1],
    "chemical_disposal",
    STAFF.nbMarcus,
    "2026-11-09T17:00:00Z",
    {
      stockItemId: STOCK_ITEM.nbClay,
      quantity: 2,
      unit: "kg",
      note: "Disposed of hardened test blocks in solid lab waste bin.",
    },
  ),
  safetyLog("nbCleanerEach", ROOM.nb[1], "chemical_use", STAFF.nbElena, "2026-11-10T13:15:00Z", {
    stockItemId: STOCK_ITEM.nbCleaner,
    quantity: 1,
    unit: "each",
    note: "Opened one sealed detergent bottle for bench prep station.",
  }),
  safetyLog("axIncident", ROOM.ax[1], "incident", STAFF.axMeena, "2026-11-07T06:45:00Z", {
    note: "Bench power supply tripped breaker during optics setup; unit tagged out.",
  }),
  safetyLog("axInspection", ROOM.ax[1], "inspection", STAFF.axKarthik, "2026-11-09T04:15:00Z", {
    note: "Pre-session bench earthing and extinguisher tag inspection complete.",
  }),
];

function riskCheck(
  id: string,
  roomId: string,
  sessionLabel: string,
  items: readonly LabRiskItem[],
  employmentId: string,
  checkedAt: string,
  blockNote: string | null = null,
): LabRiskCheck {
  return {
    id,
    tenantId: roomInfo(roomId).tenantId,
    roomId,
    sessionLabel,
    items: [...items],
    outcome: blockNote === null ? "cleared" : "blocked",
    checkedByStaffProfileId: staffId(employmentId),
    checkedAt,
    blockNote,
    createdAt: checkedAt,
  };
}

export const LAB_RISK_CHECKS: readonly LabRiskCheck[] = [
  riskCheck(
    RC.rvCleared,
    ROOM.rvNorth[1],
    "Year 10 Acid-Base Titration",
    [
      { key: "eyewash_clear", label: "Eyewash station unobstructed and flushed", result: "pass" },
      { key: "fume_hood_airflow", label: "Fume hood airflow within range", result: "pass" },
      { key: "radiation_shield", label: "Radiation shielding in place", result: "not_applicable" },
    ],
    STAFF.rvAmira,
    "2026-11-10T08:45:00Z",
  ),
  riskCheck(
    RC.nbBlocked,
    ROOM.nb[1],
    "Hardware Interfacing Lab",
    [
      {
        key: "bench_power_isolation",
        label: "Bench emergency power cutoff tested",
        result: "fail",
      },
      { key: "esd_mats", label: "Antistatic mats grounded", result: "pass" },
      { key: "chemical_hood", label: "Chemical fume extraction running", result: "not_applicable" },
    ],
    STAFF.nbElena,
    "2026-11-12T12:45:00Z",
    "Bench row C cutoff switch did not latch; lab blocked until electrical ticket is resolved.",
  ),
  riskCheck(
    RC.axCleared,
    ROOM.ax[1],
    "Optics and Laser Bench Practical",
    [
      { key: "beam_stops", label: "Optical beam stops positioned on every bench", result: "pass" },
      { key: "breaker_check", label: "Bench circuit breakers verified", result: "pass" },
      { key: "chemical_spill_kit", label: "Chemical spill kit stocked", result: "not_applicable" },
    ],
    STAFF.axMeena,
    "2026-11-11T04:30:00Z",
  ),
];

type CalibrationDetails = Pick<
  EquipmentCalibration,
  "kind" | "performedOn" | "validUntil" | "result" | "performedBy"
> &
  Partial<Pick<EquipmentCalibration, "certificateFileId" | "note">>;

function calibration(
  id: string,
  assetId: string,
  employmentId: string,
  details: CalibrationDetails,
): EquipmentCalibration {
  return {
    id,
    tenantId: assetTenant(assetId),
    assetId,
    certificateFileId: null,
    note: null,
    recordedByStaffProfileId: staffId(employmentId),
    ...details,
    ...stamps,
  };
}

export const EQUIPMENT_CALIBRATIONS: readonly EquipmentCalibration[] = [
  calibration(EC.rvProjector, ASSET.rvProjector, STAFF.rvTom, {
    kind: "calibration",
    performedOn: "2026-10-12",
    validUntil: "2027-04-12",
    result: "adjusted",
    performedBy: "Northern AV Technical",
    certificateFileId: FF.rvProjectorCert,
    note: "Optical focus and lamp power adjusted within specification.",
  }),
  calibration(EC.nbCentrifuge, ASSET.nbCentrifuge, STAFF.nbElena, {
    kind: "calibration",
    performedOn: "2026-10-15",
    validUntil: "2027-04-15",
    result: "pass",
    performedBy: "MetroLab Calibration Services",
    certificateFileId: FF.nbCentrifugeCert,
  }),
  calibration(EC.nbVan, ASSET.nbVan, STAFF.nbRobert, {
    kind: "maintenance_certificate",
    performedOn: "2026-11-01",
    validUntil: null,
    result: "fail",
    performedBy: "Albany Fleet Inspection",
    note: "Brake sensor fault logged; vehicle remains under repair until retest.",
  }),
  calibration(EC.axClassroom, ASSET.axClassroom, STAFF.axKarthik, {
    kind: "safety_test",
    performedOn: "2026-10-20",
    validUntil: "2027-04-20",
    result: "pass",
    performedBy: "Chennai Electrical Safety Lab",
    certificateFileId: FF.axSafetyCert,
    note: "Earthing resistance and residual-current breakers passed inspection.",
  }),
];
