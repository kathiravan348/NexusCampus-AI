import type { PurchaseRequisition, PurchaseRequisitionLine, Vendor } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { STAFF_EMPLOYMENT as S } from "./ids-stage5-people";
import { PURCHASE_REQUISITION as PR, VENDOR as V } from "./ids-stage5-procure";
import { STOCK_ITEM as I } from "./ids-stage5-stock";
import { STOCK_ITEMS } from "./inventory";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const { littleSteps: LS, riverside: RV, northbridge: NB, apex: AX, harmony: HM } = TENANT;

export function staffProfileOf(employmentId: string) {
  const row = STAFF_EMPLOYMENTS.find((emp) => emp.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row;
}

function institutionOf(tenantId: string) {
  const row = INSTITUTIONS.find((inst) => inst.tenantId === tenantId);
  if (!row) throw new Error(`Missing institution for ${tenantId}`);
  return row;
}

function itemOf(stockItemId: string) {
  const row = STOCK_ITEMS.find((item) => item.id === stockItemId);
  if (!row) throw new Error(`Missing stock item ${stockItemId}`);
  return row;
}

type VendorExtra = Partial<
  Pick<
    Vendor,
    | "contactName"
    | "contactEmail"
    | "phone"
    | "taxIdLast4"
    | "bankAccountLast4"
    | "einvoiceProviderKey"
    | "externalRef"
    | "status"
  >
>;

const vnd = (
  id: string,
  tenantId: string,
  code: string,
  name: string,
  extra: VendorExtra = {},
): Vendor => ({
  id,
  tenantId,
  name,
  code,
  contactName: null,
  contactEmail: null,
  phone: null,
  taxIdLast4: null,
  bankAccountLast4: null,
  einvoiceProviderKey: null,
  externalRef: null,
  status: "active",
  ...extra,
  ...stamps,
});

/** Fictional vendors across all 5 demo tenants (D140 rule 3: last 4 digits only). */
export const VENDORS: readonly Vendor[] = [
  vnd(V.lsCraft, LS, "KCS-01", "Kaveri Craft Supplies", {
    contactName: "Nandini Rao",
    contactEmail: "orders-kaveri@example.com",
    phone: "+919000000101",
    taxIdLast4: "4K92",
    bankAccountLast4: "3104",
    einvoiceProviderKey: "in_gst_irp",
    externalRef: "EXT-LS-01",
  }),
  vnd(V.lsArt, LS, "DAH-02", "Deccan Art House", {
    contactName: "Prakash Menon",
    contactEmail: "sales-deccan@example.com",
    phone: "+919000000102",
    taxIdLast4: "7M18",
    bankAccountLast4: "5219",
    einvoiceProviderKey: "in_gst_irp",
  }),
  vnd(V.rvPaper, RV, "AVS-01", "Aire Valley Stationers", {
    contactName: "Gareth Shaw",
    contactEmail: "desk-aire@example.com",
    phone: "+441130000101",
    taxIdLast4: "9P44",
    bankAccountLast4: "6012",
    einvoiceProviderKey: "uk_peppol",
    externalRef: "EXT-RV-01",
  }),
  vnd(V.rvOffice, RV, "YSS-02", "Yorkshire School Supply", {
    contactName: "Fiona Briggs",
    phone: "+441130000102",
    taxIdLast4: "3B71",
    bankAccountLast4: "7845",
    einvoiceProviderKey: "uk_peppol",
  }),
  vnd(V.rvBlocked, RV, "PBG-99", "Pennine Bulk Goods", { status: "blocked" }),
  vnd(V.nbLab, NB, "HLS-01", "Hudson Lab Supply", {
    contactName: "Diane Morales",
    contactEmail: "billing-hudson@example.com",
    phone: "+15185550101",
    taxIdLast4: "6N23",
    bankAccountLast4: "8811",
    einvoiceProviderKey: "us_edi",
    externalRef: "EXT-NB-01",
  }),
  vnd(V.nbChem, NB, "MSD-02", "Mohawk Science Distributors", {
    contactName: "Alan Cho",
    contactEmail: "quotes-mohawk@example.com",
    phone: "+15185550102",
    taxIdLast4: "2C89",
    bankAccountLast4: "1490",
  }),
  vnd(V.axStationery, AX, "CES-01", "Coromandel Exam Supplies", {
    contactName: "Vignesh Subramanian",
    contactEmail: "orders-coromandel@example.com",
    phone: "+919000000401",
    taxIdLast4: "8T55",
    bankAccountLast4: "2409",
    einvoiceProviderKey: "in_gst_irp",
    externalRef: "EXT-AX-01",
  }),
  vnd(V.axPrint, AX, "MSM-02", "Marina Stationery Mart", {
    contactName: "Kavitha Sundaram",
    contactEmail: "sales-marina@example.com",
    phone: "+919000000402",
    taxIdLast4: "5R31",
    bankAccountLast4: "9132",
    einvoiceProviderKey: "in_gst_irp",
  }),
  vnd(V.hmAudio, HM, "SAG-01", "Straits Audio Gear", {
    contactName: "Kenneth Tan",
    contactEmail: "orders-straits@example.com",
    phone: "+6560000101",
    taxIdLast4: "4S12",
    bankAccountLast4: "3308",
    einvoiceProviderKey: "sg_invoicenow",
    externalRef: "EXT-HM-01",
  }),
  vnd(V.hmSound, HM, "MSW-02", "Merlion Sound Works", {
    contactName: "Farah Lim",
    contactEmail: "quotes-merlion@example.com",
    phone: "+6560000102",
    taxIdLast4: "9W67",
    bankAccountLast4: "5520",
    einvoiceProviderKey: "sg_invoicenow",
  }),
];

type ReqMeta = readonly [id: string, number: string, requesterEmpId: string, purpose: string];
type ReqLineSpec = readonly [stockItemId: string, quantity: number];
interface ReqState {
  status: PurchaseRequisition["status"];
  sub?: string;
  by?: string;
  at?: string;
  note?: string;
}

function req(
  [id, number, requesterEmpId, purpose]: ReqMeta,
  items: readonly ReqLineSpec[],
  state: ReqState,
): PurchaseRequisition {
  const requester = staffProfileOf(requesterEmpId);
  const inst = institutionOf(requester.tenantId);
  const lines: PurchaseRequisitionLine[] = items.map(([stockItemId, quantity], i) => {
    const stock = itemOf(stockItemId);
    return {
      lineNo: i + 1,
      stockItemId,
      description: stock.name,
      quantity,
      estimatedUnitCost: stock.unitCost,
    };
  });
  return {
    id,
    tenantId: requester.tenantId,
    institutionId: inst.id,
    number,
    requestedByStaffProfileId: requester.staffProfileId,
    purpose,
    currency: inst.locale.currency,
    status: state.status,
    lines,
    submittedAt: state.sub ?? null,
    decidedByStaffProfileId: state.by ? staffProfileOf(state.by).staffProfileId : null,
    decidedAt: state.at ?? null,
    decisionNote: state.note ?? null,
    ...stamps,
  };
}

export const PURCHASE_REQUISITIONS: readonly PurchaseRequisition[] = [
  req(
    [PR.lsArtSupplies, "PR-LS-001", S.lsArjun, "Term 2 painting and craft stock"],
    [
      [I.lsPaint, 10],
      [I.lsBrush, 20],
    ],
    {
      status: "approved",
      sub: "2026-10-05T09:00:00Z",
      by: S.lsPriya,
      at: "2026-10-06T10:00:00Z",
    },
  ),
  req([PR.lsExtraBrush, "PR-LS-002", S.lsArjun, "Term 3 reserve brushes"], [[I.lsBrush, 15]], {
    status: "draft",
  }),
  req([PR.rvAutumnPaper, "PR-RV-001", S.rvTom, "Autumn exam paper stock"], [[I.rvPaper, 40]], {
    status: "approved",
    sub: "2026-10-02T09:00:00Z",
    by: S.rvHelen,
    at: "2026-10-03T11:00:00Z",
  }),
  req([PR.rvSouthPaper, "PR-RV-002", S.rvAmira, "South campus paper"], [[I.rvPaper, 25]], {
    status: "submitted",
    sub: "2026-11-04T09:00:00Z",
  }),
  req(
    [PR.nbLabSupplies, "PR-NB-001", S.nbElena, "Fall lab detergent and clay"],
    [
      [I.nbCleaner, 10],
      [I.nbClay, 30],
    ],
    {
      status: "approved",
      sub: "2026-10-01T14:00:00Z",
      by: S.nbRobert,
      at: "2026-10-02T16:00:00Z",
    },
  ),
  req([PR.nbExtraCleaner, "PR-NB-002", S.nbMarcus, "Detergent reserve"], [[I.nbCleaner, 20]], {
    status: "rejected",
    sub: "2026-10-18T14:00:00Z",
    by: S.nbRobert,
    at: "2026-10-19T15:00:00Z",
    note: "Current laboratory stock covers Fall 2026; defer until Spring 2027.",
  }),
  req([PR.nbStudioClay, "PR-NB-003", S.nbElena, "Workshop clay batch"], [[I.nbClay, 50]], {
    status: "approved",
    sub: "2026-10-20T14:00:00Z",
    by: S.nbRobert,
    at: "2026-10-21T15:00:00Z",
  }),
  req([PR.axExamPencils, "PR-AX-001", S.axMeena, "Batch 1 exam pencils"], [[I.axPencil, 12]], {
    status: "approved",
    sub: "2026-10-04T09:00:00Z",
    by: S.axKarthik,
    at: "2026-10-05T10:00:00Z",
  }),
  req([PR.axMockPacks, "PR-AX-002", S.axSuresh, "Weekend mock pencils"], [[I.axPencil, 8]], {
    status: "cancelled",
    sub: "2026-10-12T09:00:00Z",
  }),
  req([PR.axWinterPencils, "PR-AX-003", S.axMeena, "Dec exam pencils"], [[I.axPencil, 10]], {
    status: "approved",
    sub: "2026-11-02T09:00:00Z",
    by: S.axKarthik,
    at: "2026-11-03T10:00:00Z",
  }),
  req([PR.hmStageCables, "PR-HM-001", S.hmDaniel, "Recital hall cables"], [[I.hmCable, 50]], {
    status: "approved",
    sub: "2026-10-03T08:00:00Z",
    by: S.hmWeiLing,
    at: "2026-10-04T09:00:00Z",
  }),
  req([PR.hmStudioCables, "PR-HM-002", S.hmDaniel, "Practice room cables"], [[I.hmCable, 20]], {
    status: "approved",
    sub: "2026-10-14T08:00:00Z",
    by: S.hmWeiLing,
    at: "2026-10-15T09:00:00Z",
  }),
  req([PR.hmRecitalCables, "PR-HM-003", S.hmDaniel, "Showcase cables"], [[I.hmCable, 30]], {
    status: "approved",
    sub: "2026-11-01T08:00:00Z",
    by: S.hmWeiLing,
    at: "2026-11-02T09:00:00Z",
  }),
];
