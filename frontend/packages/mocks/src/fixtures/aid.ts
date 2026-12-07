import type { AidProgramme, AidSponsor } from "@nexus/contracts";
import { TENANT } from "./ids";
import { AID_PROGRAMME, AID_SPONSOR } from "./ids-stage5-aid";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

export * from "./aid-2";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function institutionFor(tenantId: string) {
  const row = INSTITUTIONS.find((item) => item.tenantId === tenantId);
  if (!row) throw new Error(`Missing institution for ${tenantId}`);
  return row;
}

function sponsor(
  id: string,
  tenantId: string,
  name: string,
  kind: AidSponsor["kind"],
  externalRef: string | null,
): AidSponsor {
  return {
    id,
    tenantId,
    name,
    kind,
    externalRef,
    contactEmail: null,
    active: true,
    ...stamps,
  };
}

export const AID_SPONSORS: readonly AidSponsor[] = [
  sponsor(
    AID_SPONSOR.lsNgo,
    TENANT.littleSteps,
    "Bengaluru Early Learning Trust",
    "ngo",
    "NGO-BLR-2026",
  ),
  sponsor(
    AID_SPONSOR.rvGov,
    TENANT.riverside,
    "West Yorkshire Education Grant Board",
    "government",
    "GOV-WY-2026",
  ),
  sponsor(
    AID_SPONSOR.nbDonor,
    TENANT.northbridge,
    "Northbridge Alumni Scholarship Endowment",
    "donor",
    "DNR-NB-2026",
  ),
  sponsor(AID_SPONSOR.axCsr, TENANT.apex, "Deccan Technology CSR Foundation", "csr", "CSR-DT-2026"),
  sponsor(AID_SPONSOR.hmInst, TENANT.harmony, "Harmony Academy Bursary Fund", "institution", null),
];

type ProgrammeInput = Pick<
  AidProgramme,
  | "id"
  | "tenantId"
  | "code"
  | "name"
  | "sponsorId"
  | "kind"
  | "maxAwardAmount"
  | "budgetAmount"
  | "opensOn"
  | "closesOn"
  | "meansTested"
  | "renewal"
> & { tenantWide?: boolean };

function programme({ tenantWide, ...details }: ProgrammeInput): AidProgramme {
  const institution = institutionFor(details.tenantId);
  return {
    ...details,
    institutionId: tenantWide ? null : institution.id,
    currency: institution.locale.currency,
    active: true,
    ...stamps,
  };
}

export const AID_PROGRAMMES: readonly AidProgramme[] = [
  programme({
    id: AID_PROGRAMME.lsNeed,
    tenantId: TENANT.littleSteps,
    code: "LS-NEED-26",
    name: "Early Years Fee Support",
    sponsorId: AID_SPONSOR.lsNgo,
    kind: "need_based",
    maxAwardAmount: 400_000,
    budgetAmount: 4_000_000,
    opensOn: "2026-06-15",
    closesOn: "2026-11-30",
    meansTested: true,
    renewal: { minGpa: null, minAttendancePercent: 80 },
  }),
  programme({
    id: AID_PROGRAMME.rvSports,
    tenantId: TENANT.riverside,
    tenantWide: true,
    code: "RV-SPORT-26",
    name: "Riverside Sports Bursary",
    sponsorId: AID_SPONSOR.rvGov,
    kind: "sports",
    maxAwardAmount: 100_000,
    budgetAmount: 1_000_000,
    opensOn: "2026-09-02",
    closesOn: "2026-12-15",
    meansTested: false,
    renewal: { minGpa: null, minAttendancePercent: 85 },
  }),
  programme({
    id: AID_PROGRAMME.rvNeed,
    tenantId: TENANT.riverside,
    code: "RV-NEED-26",
    name: "Riverside Family Assistance",
    sponsorId: null,
    kind: "need_based",
    maxAwardAmount: 120_000,
    budgetAmount: null,
    opensOn: "2026-09-02",
    closesOn: "2026-12-15",
    meansTested: true,
    renewal: null,
  }),
  programme({
    id: AID_PROGRAMME.nbMerit,
    tenantId: TENANT.northbridge,
    code: "NB-MERIT-26",
    name: "Dean Academic Merit Award",
    sponsorId: AID_SPONSOR.nbDonor,
    kind: "merit",
    maxAwardAmount: 300_000,
    budgetAmount: 3_000_000,
    opensOn: "2026-08-25",
    closesOn: "2026-12-10",
    meansTested: false,
    renewal: { minGpa: 3.5, minAttendancePercent: 85 },
  }),
  programme({
    id: AID_PROGRAMME.nbNeed,
    tenantId: TENANT.northbridge,
    code: "NB-NEED-26",
    name: "Northbridge Opportunity Grant",
    sponsorId: null,
    kind: "need_based",
    maxAwardAmount: 250_000,
    budgetAmount: 2_500_000,
    opensOn: "2026-08-25",
    closesOn: "2026-12-10",
    meansTested: true,
    renewal: { minGpa: 3.0, minAttendancePercent: 80 },
  }),
  programme({
    id: AID_PROGRAMME.axCategory,
    tenantId: TENANT.apex,
    code: "AX-CAT-26",
    name: "Apex Access Track Grant",
    sponsorId: AID_SPONSOR.axCsr,
    kind: "category",
    maxAwardAmount: 350_000,
    budgetAmount: 3_500_000,
    opensOn: "2026-09-01",
    closesOn: "2026-12-20",
    meansTested: true,
    renewal: { minGpa: 7.5, minAttendancePercent: 85 },
  }),
  programme({
    id: AID_PROGRAMME.hmOther,
    tenantId: TENANT.harmony,
    code: "HM-ARTS-26",
    name: "Harmony Instrument Stipend",
    sponsorId: AID_SPONSOR.hmInst,
    kind: "other",
    maxAwardAmount: 80_000,
    budgetAmount: 800_000,
    opensOn: "2026-02-01",
    closesOn: "2026-11-30",
    meansTested: true,
    renewal: { minGpa: null, minAttendancePercent: 80 },
  }),
];
