import {
  ESG_ACTIVITY_CATEGORY,
  ESG_CATEGORY_UNIT,
  type EsgActivity,
  type EsgCarbonReport,
  type EsgCarbonReportLine,
  type EsgEmissionFactor,
  type EsgReportDraftSuggestion,
  type EsgResourceRecord,
} from "../../../contracts/src/esg";
import { EDGE_STAFF } from "./edge-nodes";
import { INSTITUTION, TENANT } from "./ids";
import { ROOM } from "./ids-stage3";
import {
  ESG_FX_DRAFT,
  ESG_FX_FACTOR,
  ESG_FX_RECORD,
  ESG_FX_REPORT,
  esgFxFactorId,
} from "./ids-stage7-esg";
import { IOT_METER } from "./ids-stage7-iot";
import { GATE_STAFF } from "./visitors-gate";

const unitOf = (activity: EsgActivity) => ESG_CATEGORY_UNIT[ESG_ACTIVITY_CATEGORY[activity]];
const round = (value: number) => Math.round(value * 100) / 100;

/** Simple invented numbers: never use them for a real report. */
const PLATFORM_KG: Record<EsgActivity, number> = {
  electricity: 0.7,
  gas: 0.2,
  diesel: 0.3,
  solar_generated: 0,
  mains: 0.0005,
  borewell: 0.0002,
  rainwater: 0,
  landfill: 0.5,
  recycled: 0.1,
  composted: 0.05,
  hazardous: 1.5,
  bus: 0.1,
  car: 0.2,
  two_wheeler: 0.1,
  rail: 0.05,
  air: 0.3,
  walk_cycle: 0,
};

const factor = (
  id: string,
  activity: EsgActivity,
  kgCo2ePerUnit: number,
  extra: Partial<EsgEmissionFactor> = {},
): EsgEmissionFactor => ({
  id,
  tenantId: null,
  activity,
  unit: unitOf(activity),
  kgCo2ePerUnit,
  sourceLabel: "Demo factor — not for reporting",
  validFrom: "2026-04-01",
  validTo: null,
  createdAt: "2026-04-01T06:00:00Z",
  ...extra,
});

export const ESG_FX_FACTORS: readonly EsgEmissionFactor[] = [
  ...(Object.keys(PLATFORM_KG) as EsgActivity[]).map((activity) =>
    factor(esgFxFactorId(activity), activity, PLATFORM_KG[activity]),
  ),
  factor(ESG_FX_FACTOR.rvElectricity, "electricity", 0.5, { tenantId: TENANT.riverside }),
  factor(ESG_FX_FACTOR.expiredElectricity, "electricity", 0.8, {
    validFrom: "2025-04-01",
    validTo: "2026-03-31",
    createdAt: "2025-04-01T06:00:00Z",
  }),
];

const OCTOBER = { periodStart: "2026-10-01", periodEnd: "2026-10-31" } as const;
const SEPTEMBER = { periodStart: "2026-09-01", periodEnd: "2026-09-30" } as const;

const TENANT_BASE = {
  rv: {
    tenantId: TENANT.riverside,
    institutionId: INSTITUTION.riversideSchool,
    recordedByStaffProfileId: GATE_STAFF.rv,
  },
  nb: {
    tenantId: TENANT.northbridge,
    institutionId: INSTITUTION.northbridge,
    recordedByStaffProfileId: GATE_STAFF.nb,
  },
} as const;

/** Totals only: travel is a total per mode from at least five people (D216 rule 9). */
const record = (
  key: keyof typeof ESG_FX_RECORD,
  activity: EsgActivity,
  quantity: number,
  extra: Partial<EsgResourceRecord> = {},
): EsgResourceRecord => ({
  ...TENANT_BASE[key.startsWith("rv") ? "rv" : "nb"],
  ...OCTOBER,
  id: ESG_FX_RECORD[key],
  facilityId: null,
  category: ESG_ACTIVITY_CATEGORY[activity],
  activity,
  unit: unitOf(activity),
  quantity,
  source: "manual",
  meterId: null,
  participantCount: null,
  createdAt: "2026-11-02T06:00:00Z",
  ...extra,
});
const metered = (meterId: string) =>
  ({ source: "meter", meterId, recordedByStaffProfileId: null }) as const;

export const ESG_FX_RECORDS: readonly EsgResourceRecord[] = [
  record("rvElectricity", "electricity", 12_400, metered(IOT_METER.rvElectricity)),
  record("rvMains", "mains", 186_000, metered(IOT_METER.rvWater)),
  record("rvDiesel", "diesel", 300),
  record("rvLandfill", "landfill", 420),
  record("rvRecycled", "recycled", 310),
  record("rvComposted", "composted", 260, { facilityId: ROOM.rvNorth[1] }),
  record("rvBus", "bus", 9_200, { participantCount: 184 }),
  record("rvCar", "car", 3_100, { participantCount: 62 }),
  record("rvWalkCycle", "walk_cycle", 1_450, { participantCount: 58 }),
  record("nbElectricity", "electricity", 48_000, { source: "import" }),
  record("nbGas", "gas", 9_000, { source: "import" }),
  record("nbRail", "rail", 5_200, { participantCount: 26 }),
  record("nbAir", "air", 21_000, { participantCount: 9 }),
  record("nbHazardous", "hazardous", 35.5),
];

/** The tenant's own factor wins over the platform factor of the same period. */
function reportLine(
  tenantId: string,
  activity: EsgActivity,
  quantity: number,
  day: string,
): EsgCarbonReportLine {
  const valid = ESG_FX_FACTORS.filter(
    (row) =>
      row.activity === activity &&
      row.validFrom <= day &&
      (row.validTo === null || row.validTo >= day),
  );
  const used =
    valid.find((row) => row.tenantId === tenantId) ?? valid.find((row) => row.tenantId === null);
  if (!used) throw new Error(`Missing factor for ${activity}`);
  const kgCo2e = round(quantity * used.kgCo2ePerUnit);
  return { activity, quantity, unit: used.unit, factorId: used.id, kgCo2e };
}

function octoberLines(tenantId: string): EsgCarbonReportLine[] {
  const totals = new Map<EsgActivity, number>();
  for (const row of ESG_FX_RECORDS.filter((item) => item.tenantId === tenantId))
    totals.set(row.activity, (totals.get(row.activity) ?? 0) + row.quantity);
  return [...totals].map(([activity, quantity]) =>
    reportLine(tenantId, activity, quantity, OCTOBER.periodStart),
  );
}

const fixedLine = (
  activity: EsgActivity,
  quantity: number,
  factorId: string,
  kgCo2e: number,
): EsgCarbonReportLine => ({ activity, quantity, unit: unitOf(activity), factorId, kgCo2e });

type ReportState = Pick<
  EsgCarbonReport,
  "status" | "narrative" | "approvedByStaffProfileId" | "approvedAt" | "createdAt"
>;
const report = (
  id: string,
  tenant: keyof typeof TENANT_BASE,
  period: typeof OCTOBER | typeof SEPTEMBER,
  lines: EsgCarbonReportLine[],
  state: ReportState,
): EsgCarbonReport => ({
  id,
  tenantId: TENANT_BASE[tenant].tenantId,
  institutionId: TENANT_BASE[tenant].institutionId,
  ...period,
  lines,
  totalKgCo2e: round(lines.reduce((sum, line) => sum + line.kgCo2e, 0)),
  ...state,
});

const SEPTEMBER_NARRATIVE =
  "In September the school recorded 6,780 kg CO₂e. Electricity made up most of it, followed by bus travel.";

export const ESG_FX_REPORTS: readonly EsgCarbonReport[] = [
  report(ESG_FX_REPORT.rvOctober, "rv", OCTOBER, octoberLines(TENANT.riverside), {
    status: "draft",
    narrative: null,
    approvedByStaffProfileId: null,
    approvedAt: null,
    createdAt: "2026-11-03T06:00:00Z",
  }),
  report(
    ESG_FX_REPORT.rvSeptember,
    "rv",
    SEPTEMBER,
    [
      fixedLine("electricity", 11_800, ESG_FX_FACTOR.rvElectricity, 5_900),
      fixedLine("bus", 8_800, esgFxFactorId("bus"), 880),
    ],
    {
      status: "approved",
      narrative: SEPTEMBER_NARRATIVE,
      approvedByStaffProfileId: GATE_STAFF.rvLead,
      approvedAt: "2026-10-09T06:00:00Z",
      createdAt: "2026-10-05T06:00:00Z",
    },
  ),
  report(ESG_FX_REPORT.nbOctober, "nb", OCTOBER, octoberLines(TENANT.northbridge), {
    status: "approved",
    narrative: null,
    approvedByStaffProfileId: EDGE_STAFF.nb.requester,
    approvedAt: "2026-11-09T06:00:00Z",
    createdAt: "2026-11-03T06:00:00Z",
  }),
  report(
    ESG_FX_REPORT.nbSeptember,
    "nb",
    SEPTEMBER,
    [
      fixedLine("electricity", 47_000, esgFxFactorId("electricity"), 32_900),
      fixedLine("gas", 8_000, esgFxFactorId("gas"), 1_600),
    ],
    {
      status: "withdrawn",
      narrative: "Withdrawn: the September gas total was imported twice.",
      approvedByStaffProfileId: EDGE_STAFF.nb.requester,
      approvedAt: "2026-10-09T06:00:00Z",
      createdAt: "2026-10-05T06:00:00Z",
    },
  ),
];

/** AI drafts from a report's totals only. Accepting one never approves the report (D216 rule 2). */
export const ESG_FX_DRAFTS: readonly EsgReportDraftSuggestion[] = [
  {
    id: ESG_FX_DRAFT.rvOctober,
    tenantId: TENANT.riverside,
    reportId: ESG_FX_REPORT.rvOctober,
    locale: "hi-IN",
    proposedNarrative:
      "अक्टूबर में विद्यालय का कुल उत्सर्जन 8,177 किग्रा CO₂e रहा। इसका सबसे बड़ा हिस्सा बिजली से आया।",
    highlights: ["बिजली से 6,200 किग्रा CO₂e", "बस यात्रा से 920 किग्रा CO₂e"],
    reasons: ["यह मसौदा केवल रिपोर्ट के कुल आँकड़ों से बना है।"],
    decision: "pending",
    decidedByStaffProfileId: null,
    decidedAt: null,
    createdAt: "2026-11-03T07:00:00Z",
  },
  {
    id: ESG_FX_DRAFT.rvSeptember,
    tenantId: TENANT.riverside,
    reportId: ESG_FX_REPORT.rvSeptember,
    locale: "en-IN",
    proposedNarrative: SEPTEMBER_NARRATIVE,
    highlights: ["Electricity: 5,900 kg CO₂e", "Bus travel: 880 kg CO₂e"],
    reasons: ["Drafted from the report totals only."],
    decision: "accepted",
    decidedByStaffProfileId: GATE_STAFF.rv,
    decidedAt: "2026-10-06T06:00:00Z",
    createdAt: "2026-10-05T07:00:00Z",
  },
  {
    id: ESG_FX_DRAFT.nbOctober,
    tenantId: TENANT.northbridge,
    reportId: ESG_FX_REPORT.nbOctober,
    locale: "en-US",
    proposedNarrative: "October emissions were 42,013.25 kg CO₂e, mostly from electricity.",
    highlights: ["Air travel: 6,300 kg CO₂e"],
    reasons: ["Drafted from the report totals only."],
    decision: "dismissed",
    decidedByStaffProfileId: GATE_STAFF.nb,
    decidedAt: "2026-11-04T06:00:00Z",
    createdAt: "2026-11-03T07:00:00Z",
  },
];
