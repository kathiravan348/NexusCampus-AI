import {
  HiredDriverContactsSchema,
  TripDriverSheetSchema,
  TripTravelViewSchema,
  type BusPaperKind,
  type DriverRole,
  type DrivingBreach,
  type HiredDriverContacts,
  type TravelStopKind,
  type Trip,
  type TripDriverSheet,
  type TripTravelView,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate, type Viewer } from "../context";
import { mockDb } from "../db";
import { allowedAt } from "./m02Granting";
import { canManageGroups, groupsStore, type StoredBus } from "./m66-groups-store";
import { staffName } from "./m66-journey-store";
import { tenantRow } from "./m53-writes";

const MANAGE = "m66.trips.manage";
const REQUIRED_PAPERS: readonly BusPaperKind[] = [
  "registration",
  "insurance",
  "permit",
  "fitness",
  "driver_licence",
];

export interface StoredDrivingRule {
  tenantId: string;
  institutionId: string;
  maxDriveMinutes: number;
  minBreakMinutes: number;
  maxDailyDriveMinutes: number;
  source: string;
  verifiedByStaffProfileId: string;
  verifiedAt: string;
}

export interface StoredBusStop {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  busId: string;
  position: number;
  kind: TravelStopKind;
  place: string;
  plannedAt: string;
  minutes: number;
  checkpointId: string | null;
}

export interface StoredBusDriver {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  busId: string;
  position: number;
  role: DriverRole;
  staffProfileId: string | null;
  startsAt: string;
  endsAt: string;
}

export interface StoredHiredBus {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  busId: string;
  company: string;
  plate: string;
  seats: number;
  driverName: string;
  driverPhone: string;
  updatedAt: string;
  updatedByStaffProfileId: string;
}

export interface StoredBusPaper {
  id: string;
  tenantId: string;
  tripId: string;
  tripVersion: number;
  busId: string;
  kind: BusPaperKind;
  last4: string;
  validUntil: string;
  checkedByStaffProfileId: string;
  checkedAt: string;
}

export interface TravelStore {
  rules: Map<string, StoredDrivingRule>;
  stops: StoredBusStop[];
  drivers: StoredBusDriver[];
  hired: StoredHiredBus[];
  papers: StoredBusPaper[];
  hiredBusIds: Set<string>;
  schoolPhones: Map<string, string>;
}

const stores = new WeakMap<object, TravelStore>();
export function travelStore(): TravelStore {
  let s = stores.get(mockDb.trips);
  if (!s) {
    s = {
      rules: new Map(),
      stops: [],
      drivers: [],
      hired: [],
      papers: [],
      hiredBusIds: new Set(),
      schoolPhones: new Map(),
    };
    stores.set(mockDb.trips, s);
  }
  return s;
}

export function tripReturnDate(trip: Trip): {
  institutionId: string;
  schoolName: string;
  timeZone: string;
  returnDate: string;
} {
  const campus = tenantRow(mockDb.campuses, trip.tenantId, trip.campusId);
  const inst = tenantRow(mockDb.institutions, trip.tenantId, campus.institutionId);
  const ver = ofTenant(mockDb.tripVersions, trip.tenantId).find(
    (v) => v.tripId === trip.id && v.version === trip.currentVersion,
  );
  if (!ver) throw new ApiFailure("not_found");
  return {
    institutionId: inst.id,
    schoolName: inst.name,
    timeZone: campus.timeZone ?? inst.locale.timeZone,
    returnDate: tenantDate(trip.tenantId, new Date(ver.returnsAt)),
  };
}

function busReadiness(
  tenantId: string,
  bus: StoredBus,
  returnDate: string,
): { ready: boolean; ownValid: boolean | null; missing: BusPaperKind[]; expired: BusPaperKind[] } {
  const ts = travelStore();
  if (ts.hiredBusIds.has(bus.id)) {
    const hired = ts.hired.find((h) => h.busId === bus.id);
    const papers = ts.papers.filter((p) => p.busId === bus.id);
    const byKind = new Map(papers.map((p) => [p.kind, p]));
    const missing = REQUIRED_PAPERS.filter((k) => !byKind.has(k));
    const expired = REQUIRED_PAPERS.filter((k) => {
      const p = byKind.get(k);
      return p !== undefined && p.validUntil < returnDate;
    });
    return {
      ready: hired !== undefined && missing.length === 0 && expired.length === 0,
      ownValid: null,
      missing,
      expired,
    };
  }
  if (bus.vehicleId) {
    const v = ofTenant(mockDb.vehicles, tenantId).find((row) => row.id === bus.vehicleId);
    const valid =
      v !== undefined &&
      v.active &&
      v.fitnessCertificateExpiresOn !== null &&
      v.fitnessCertificateExpiresOn >= returnDate;
    return { ready: valid, ownValid: valid, missing: [], expired: [] };
  }
  // Neither a school vehicle nor a hired bus is named, so nothing about it has been checked.
  return { ready: false, ownValid: null, missing: [], expired: [] };
}

export function mockBusesReadyForDeparture(trip: Trip): boolean {
  const buses = groupsStore().buses.filter(
    (b) => b.tripId === trip.id && b.tripVersion === trip.currentVersion,
  );
  if (buses.length === 0) return true;
  const { returnDate } = tripReturnDate(trip);
  return buses.every((b) => busReadiness(trip.tenantId, b, returnDate).ready);
}

function computeBreaches(
  rule: StoredDrivingRule | undefined,
  buses: StoredBus[],
  drivers: StoredBusDriver[],
  timeZone: string,
): DrivingBreach[] {
  if (!rule) return [];
  const busLabels = new Map(buses.map((b) => [b.id, b.label]));
  const grouped = new Map<string, StoredBusDriver[]>();
  for (const d of drivers) {
    // Own staff are followed across every bus of the trip; a hired driver only within the bus.
    const key = d.staffProfileId ?? `hired:${d.role}\u0000${d.busId}`;
    grouped.set(key, [...(grouped.get(key) ?? []), d]);
  }
  const breaches: DrivingBreach[] = [];
  const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone });
  for (const [key, periods] of grouped) {
    const driverKey = key.split("\u0000")[0]!;
    periods.sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id),
    );
    const label = driverKey.startsWith("hired:") ? null : staffName(rule.tenantId, driverKey);
    const driverRole = periods[0]!.role;
    let stretch = 0;
    let prevEnd: number | null = null;
    const daily = new Map<string, { minutes: number; busId: string }>();
    for (const p of periods) {
      const { busId } = p;
      const sMs = Date.parse(p.startsAt);
      const eMs = Date.parse(p.endsAt);
      const dur = Math.floor((eMs - sMs) / 60_000);
      if (prevEnd !== null) {
        const gap = Math.floor((sMs - prevEnd) / 60_000);
        if (gap > 0 && gap < rule.minBreakMinutes) {
          breaches.push({
            busId,
            busLabel: busLabels.get(busId) ?? busId,
            kind: "break_too_short",
            driverLabel: label,
            driverRole,
            actualMinutes: gap,
            limitMinutes: rule.minBreakMinutes,
            source: rule.source,
          });
          stretch += dur;
        } else if (gap <= 0) {
          stretch += dur;
        } else {
          stretch = dur;
        }
      } else {
        stretch = dur;
      }
      if (stretch > rule.maxDriveMinutes) {
        breaches.push({
          busId,
          busLabel: busLabels.get(busId) ?? busId,
          kind: "stretch_too_long",
          driverLabel: label,
          driverRole,
          actualMinutes: stretch,
          limitMinutes: rule.maxDriveMinutes,
          source: rule.source,
        });
      }
      prevEnd = eMs;
      for (let at = sMs; at < eMs; at += 60_000) {
        const day = dayFormat.format(at);
        daily.set(day, { minutes: (daily.get(day)?.minutes ?? 0) + 1, busId });
      }
    }
    for (const { minutes: dayMins, busId } of daily.values()) {
      if (dayMins > rule.maxDailyDriveMinutes) {
        breaches.push({
          busId,
          busLabel: busLabels.get(busId) ?? busId,
          kind: "daily_limit_exceeded",
          driverLabel: label,
          driverRole,
          actualMinutes: dayMins,
          limitMinutes: rule.maxDailyDriveMinutes,
          source: rule.source,
        });
      }
    }
  }
  return breaches;
}

export function buildTravelView(
  viewer: Viewer,
  trip: Trip,
  staffId: string | undefined,
): TripTravelView {
  const ts = travelStore();
  const campus = tenantRow(mockDb.campuses, viewer.tenantId, trip.campusId);
  const { institutionId, timeZone, returnDate } = tripReturnDate(trip);
  const buses = groupsStore()
    .buses.filter((b) => b.tripId === trip.id && b.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const stops = ts.stops
    .filter((s) => s.tripId === trip.id && s.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const drivers = ts.drivers
    .filter((d) => d.tripId === trip.id && d.tripVersion === trip.currentVersion)
    .sort((a, b) => a.position - b.position);
  const rule = ts.rules.get(`${trip.tenantId}:${institutionId}`);
  const breaches = computeBreaches(rule, buses, drivers, timeZone);
  const canManage = canManageGroups(viewer, trip);
  const canEditRule =
    allowedAt(viewer, MANAGE, campus.institutionId, campus.id) && staffId !== undefined;

  const outBuses = buses.map((b) => {
    const veh = b.vehicleId
      ? ofTenant(mockDb.vehicles, trip.tenantId).find((v) => v.id === b.vehicleId)
      : undefined;
    const hired = ts.hired.find((h) => h.busId === b.id);
    const bPapers = ts.papers
      .filter((p) => p.busId === b.id)
      .sort((a, c) => a.kind.localeCompare(c.kind));
    const { ready, ownValid, missing, expired } = busReadiness(trip.tenantId, b, returnDate);
    return {
      busId: b.id,
      label: b.label,
      seats: b.seats,
      isHired: ts.hiredBusIds.has(b.id),
      vehicleId: b.vehicleId,
      ownVehiclePlate: veh?.plate ?? null,
      ownFitnessExpiresOn: veh?.fitnessCertificateExpiresOn ?? null,
      ownFitnessValid: ownValid,
      schoolPhone: ts.schoolPhones.get(b.id) ?? null,
      stops: stops
        .filter((s) => s.busId === b.id)
        .map((s) => ({
          id: s.id,
          position: s.position,
          kind: s.kind,
          place: s.place,
          plannedAt: s.plannedAt,
          minutes: s.minutes,
          checkpointId: s.checkpointId,
        })),
      drivers: drivers
        .filter((d) => d.busId === b.id)
        .map((d) => ({
          id: d.id,
          position: d.position,
          role: d.role,
          staffProfileId: d.staffProfileId,
          driverName: d.staffProfileId ? staffName(trip.tenantId, d.staffProfileId) : null,
          startsAt: d.startsAt,
          endsAt: d.endsAt,
        })),
      hired: hired
        ? {
            company: hired.company,
            plate: hired.plate,
            seats: hired.seats,
            hasDriverContact: true,
            papers: bPapers.map((p) => ({
              kind: p.kind,
              last4: p.last4,
              validUntil: p.validUntil,
              validForReturn: p.validUntil >= returnDate,
              checkedByName: staffName(trip.tenantId, p.checkedByStaffProfileId),
              checkedAt: p.checkedAt,
            })),
            missingPapers: missing,
            expiredPapers: expired,
            readyForDeparture: ready,
          }
        : null,
      readyForDeparture: ready,
    };
  });

  return TripTravelViewSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    returnDate,
    timeZone,
    canManage,
    canEditRule,
    drivingRule: rule
      ? {
          institutionId: rule.institutionId,
          maxDriveMinutes: rule.maxDriveMinutes,
          minBreakMinutes: rule.minBreakMinutes,
          maxDailyDriveMinutes: rule.maxDailyDriveMinutes,
          source: rule.source,
          verifiedByStaffProfileId: rule.verifiedByStaffProfileId,
          verifiedByName: staffName(trip.tenantId, rule.verifiedByStaffProfileId),
          verifiedAt: rule.verifiedAt,
        }
      : null,
    ruleStatus: !rule ? "unconfigured" : breaches.length > 0 ? "breaches_found" : "within_rule",
    breaches,
    buses: outBuses,
    allBusesReady: outBuses.every((b) => b.readyForDeparture),
  });
}

export function buildHiredContacts(trip: Trip): HiredDriverContacts {
  const ts = travelStore();
  const busLabels = new Map(
    groupsStore()
      .buses.filter((b) => b.tripId === trip.id && b.tripVersion === trip.currentVersion)
      .map((b) => [b.id, b.label]),
  );
  return HiredDriverContactsSchema.parse({
    tripId: trip.id,
    tripVersion: trip.currentVersion,
    items: ts.hired
      .filter((h) => h.tripId === trip.id && h.tripVersion === trip.currentVersion)
      .sort((a, b) => a.busId.localeCompare(b.busId))
      .map((h) => ({
        busId: h.busId,
        busLabel: busLabels.get(h.busId) ?? h.busId,
        company: h.company,
        plate: h.plate,
        driverName: h.driverName,
        driverPhone: h.driverPhone,
      })),
  });
}

export function buildDriverSheet(trip: Trip, busId: string): TripDriverSheet {
  const bus = groupsStore().buses.find(
    (b) => b.id === busId && b.tripId === trip.id && b.tripVersion === trip.currentVersion,
  );
  if (!bus) throw new ApiFailure("not_found");
  const ver = ofTenant(mockDb.tripVersions, trip.tenantId).find(
    (v) => v.tripId === trip.id && v.version === trip.currentVersion,
  );
  if (!ver) throw new ApiFailure("not_found");
  const { schoolName, timeZone } = tripReturnDate(trip);
  const ts = travelStore();
  return TripDriverSheetSchema.parse({
    tripTitle: trip.title,
    busLabel: bus.label,
    destination: ver.destination,
    departsAt: ver.departsAt,
    returnsAt: ver.returnsAt,
    timeZone,
    schoolName,
    schoolPhone: ts.schoolPhones.get(bus.id) ?? null,
    stops: ts.stops
      .filter((s) => s.busId === bus.id && s.tripVersion === trip.currentVersion)
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ kind: s.kind, place: s.place, plannedAt: s.plannedAt, minutes: s.minutes })),
  });
}
