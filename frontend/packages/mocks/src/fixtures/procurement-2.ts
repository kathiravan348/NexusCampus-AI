import type { ProcurementQuoteComparison, VendorQuote, VendorQuoteLine } from "@nexus/contracts";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  PROCURE_FILE as FILE,
  PURCHASE_REQUISITION as PR,
  QUOTE_COMPARISON as QC,
  VENDOR as V,
  VENDOR_QUOTE as VQ,
} from "./ids-stage5-procure";
import { PURCHASE_REQUISITIONS, staffProfileOf } from "./procurement";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

type QuoteRef = readonly [id: string, requisitionId: string, vendorId: string, quoteRef: string];
type QuoteDates = readonly [receivedAt: string, validUntil: string];
type QuoteLineSpec = readonly [unitPrice: number, leadTimeDays: number | null];

function quote(
  [id, requisitionId, vendorId, quoteRef]: QuoteRef,
  [receivedAt, validUntil]: QuoteDates,
  specs: readonly QuoteLineSpec[],
  fileId: string | null = null,
): VendorQuote {
  const req = PURCHASE_REQUISITIONS.find((row) => row.id === requisitionId);
  if (!req) throw new Error(`Missing requisition ${requisitionId}`);
  const lines: VendorQuoteLine[] = specs.map(([unitPrice, leadTimeDays], index) => ({
    lineNo: index + 1,
    unitPrice,
    leadTimeDays,
  }));
  const totalAmount = lines.reduce((sum, line) => {
    const reqLine = req.lines.find((row) => row.lineNo === line.lineNo);
    if (!reqLine) throw new Error(`Missing requisition line ${line.lineNo} on ${requisitionId}`);
    return sum + line.unitPrice * reqLine.quantity;
  }, 0);
  return {
    id,
    tenantId: req.tenantId,
    requisitionId,
    vendorId,
    quoteRef,
    currency: req.currency,
    validUntil,
    lines,
    totalAmount,
    fileId,
    receivedAt,
    ...stamps,
  };
}

export const VENDOR_QUOTES: readonly VendorQuote[] = [
  quote(
    [VQ.lsCraft, PR.lsArtSupplies, V.lsCraft, "Q-LS-001"],
    ["2026-10-07T09:00:00Z", "2026-11-30"],
    [
      [17500, 4],
      [6200, 4],
    ],
    FILE.quoteLsCraft,
  ),
  quote(
    [VQ.lsArt, PR.lsArtSupplies, V.lsArt, "Q-LS-002"],
    ["2026-10-07T11:00:00Z", "2026-11-30"],
    [
      [18200, 2],
      [6500, 2],
    ],
  ),
  quote(
    [VQ.rvPaper, PR.rvAutumnPaper, V.rvPaper, "Q-RV-001"],
    ["2026-10-04T09:00:00Z", "2026-11-30"],
    [[430, 7]],
  ),
  quote(
    [VQ.rvOffice, PR.rvAutumnPaper, V.rvOffice, "Q-RV-002"],
    ["2026-10-04T11:00:00Z", "2026-11-30"],
    [[450, 2]],
    FILE.quoteRvOffice,
  ),
  quote(
    [VQ.rvPaperSouth, PR.rvSouthPaper, V.rvPaper, "Q-RV-003"],
    ["2026-11-05T09:00:00Z", "2026-12-15"],
    [[440, 5]],
  ),
  quote(
    [VQ.rvOfficeSouth, PR.rvSouthPaper, V.rvOffice, "Q-RV-004"],
    ["2026-11-05T11:00:00Z", "2026-12-15"],
    [[455, 2]],
  ),
  quote(
    [VQ.nbLab, PR.nbLabSupplies, V.nbLab, "Q-NB-001"],
    ["2026-10-03T14:00:00Z", "2026-11-30"],
    [
      [1900, 3],
      [280, 3],
    ],
    FILE.quoteNbLab,
  ),
  quote(
    [VQ.nbChem, PR.nbLabSupplies, V.nbChem, "Q-NB-002"],
    ["2026-10-03T16:00:00Z", "2026-11-30"],
    [
      [2050, 5],
      [300, 5],
    ],
  ),
  quote(
    [VQ.nbLabClay, PR.nbStudioClay, V.nbLab, "Q-NB-003"],
    ["2026-10-22T14:00:00Z", "2026-12-01"],
    [[340, 14]],
  ),
  quote(
    [VQ.nbChemClay, PR.nbStudioClay, V.nbChem, "Q-NB-004"],
    ["2026-10-22T16:00:00Z", "2026-12-01"],
    [[360, 10]],
  ),
  quote(
    [VQ.axStationery, PR.axExamPencils, V.axStationery, "Q-AX-001"],
    ["2026-10-06T09:00:00Z", "2026-11-30"],
    [[12000, 3]],
    FILE.quoteAxStationery,
  ),
  quote(
    [VQ.axPrint, PR.axExamPencils, V.axPrint, "Q-AX-002"],
    ["2026-10-06T11:00:00Z", "2026-11-30"],
    [[12600, 5]],
  ),
  quote(
    [VQ.axStationeryWinter, PR.axWinterPencils, V.axStationery, "Q-AX-003"],
    ["2026-11-04T09:00:00Z", "2026-12-20"],
    [[12200, 3]],
  ),
  quote(
    [VQ.axPrintWinter, PR.axWinterPencils, V.axPrint, "Q-AX-004"],
    ["2026-11-04T11:00:00Z", "2026-12-20"],
    [[12500, 4]],
  ),
  quote(
    [VQ.hmAudio, PR.hmStageCables, V.hmAudio, "Q-HM-001"],
    ["2026-10-05T08:00:00Z", "2026-11-30"],
    [[260, 2]],
    FILE.quoteHmAudio,
  ),
  quote(
    [VQ.hmSound, PR.hmStageCables, V.hmSound, "Q-HM-002"],
    ["2026-10-05T10:00:00Z", "2026-11-30"],
    [[275, 4]],
  ),
  quote(
    [VQ.hmAudioStudio, PR.hmStudioCables, V.hmAudio, "Q-HM-003"],
    ["2026-10-16T08:00:00Z", "2026-12-15"],
    [[265, 2]],
  ),
  quote(
    [VQ.hmSoundStudio, PR.hmStudioCables, V.hmSound, "Q-HM-004"],
    ["2026-10-16T10:00:00Z", "2026-12-15"],
    [[280, 3]],
  ),
  quote(
    [VQ.hmAudioRecital, PR.hmRecitalCables, V.hmAudio, "Q-HM-005"],
    ["2026-11-03T08:00:00Z", "2026-12-20"],
    [[260, 2]],
  ),
  quote(
    [VQ.hmSoundRecital, PR.hmRecitalCables, V.hmSound, "Q-HM-006"],
    ["2026-11-03T10:00:00Z", "2026-12-20"],
    [[270, 5]],
  ),
];

type ComparisonMeta = readonly [id: string, requisitionId: string, createdAt: string];
type RankedQuotes = readonly [string, string, ...string[]];
interface ComparisonDecision {
  decision: ProcurementQuoteComparison["decision"];
  chosenQuoteId?: string;
  by?: string;
  at?: string;
}

function compare(
  [id, requisitionId, createdAt]: ComparisonMeta,
  ranked: RankedQuotes,
  reasons: readonly string[],
  state: ComparisonDecision,
): ProcurementQuoteComparison {
  const req = PURCHASE_REQUISITIONS.find((row) => row.id === requisitionId);
  if (!req) throw new Error(`Missing requisition ${requisitionId}`);
  return {
    id,
    tenantId: req.tenantId,
    requisitionId,
    aiGenerated: true,
    rankedQuoteIds: [...ranked],
    recommendedQuoteId: ranked[0],
    reasons: [...reasons],
    createdAt,
    decision: state.decision,
    chosenQuoteId: state.chosenQuoteId ?? null,
    decidedByStaffProfileId: state.by ? staffProfileOf(state.by).staffProfileId : null,
    decidedAt: state.at ?? null,
  };
}

/** AI quote comparisons cite price, lead time and terms only; a person always decides (A-4, A-5). */
export const PROCUREMENT_QUOTE_COMPARISONS: readonly ProcurementQuoteComparison[] = [
  compare(
    [QC.lsArtSupplies, PR.lsArtSupplies, "2026-10-07T14:00:00Z"],
    [VQ.lsCraft, VQ.lsArt],
    [
      "Lowest combined price by 130 INR with 30-day credit terms.",
      "Standard 4-day lead time fits the Term 2 supply schedule.",
    ],
    { decision: "accepted", by: STAFF.lsPriya, at: "2026-10-08T08:00:00Z" },
  ),
  compare(
    [QC.rvAutumnPaper, PR.rvAutumnPaper, "2026-10-05T09:00:00Z"],
    [VQ.rvPaper, VQ.rvOffice],
    [
      "Top-ranked quote has a 4.4% lower unit price with a 7-day lead time.",
      "Override selected the second quote for its 2-day delivery lead time and net-30 terms.",
    ],
    {
      decision: "overridden",
      chosenQuoteId: VQ.rvOffice,
      by: STAFF.rvHelen,
      at: "2026-10-05T15:00:00Z",
    },
  ),
  compare(
    [QC.rvSouthPaper, PR.rvSouthPaper, "2026-11-06T09:00:00Z"],
    [VQ.rvPaperSouth, VQ.rvOfficeSouth],
    [
      "Lowest unit price at 4.40 GBP per ream on net-30 terms.",
      "Alternative quote shortens lead time from 5 days to 2 days for a 3.4% price premium.",
    ],
    { decision: "pending" },
  ),
  compare(
    [QC.nbLabSupplies, PR.nbLabSupplies, "2026-10-04T14:00:00Z"],
    [VQ.nbLab, VQ.nbChem],
    [
      "Lower combined total by 21.00 USD and shorter 3-day lead time.",
      "Includes net-30 terms with no freight surcharge.",
    ],
    { decision: "accepted", by: STAFF.nbRobert, at: "2026-10-05T13:00:00Z" },
  ),
  compare(
    [QC.nbStudioClay, PR.nbStudioClay, "2026-10-23T14:00:00Z"],
    [VQ.nbLabClay, VQ.nbChemClay],
    [
      "Both quoted unit prices exceed the budget estimate by more than 17%.",
      "Lead times of 10 to 14 days exceed the required delivery window.",
    ],
    { decision: "rejected", by: STAFF.nbRobert, at: "2026-10-24T15:00:00Z" },
  ),
  compare(
    [QC.axExamPencils, PR.axExamPencils, "2026-10-06T14:00:00Z"],
    [VQ.axStationery, VQ.axPrint],
    ["Lowest unit price at 120 INR per box with a 3-day lead time."],
    { decision: "accepted", by: STAFF.axKarthik, at: "2026-10-07T08:00:00Z" },
  ),
  compare(
    [QC.axWinterPencils, PR.axWinterPencils, "2026-11-04T14:00:00Z"],
    [VQ.axStationeryWinter, VQ.axPrintWinter],
    ["Lowest total price by 30 INR with a 3-day delivery lead time."],
    { decision: "accepted", by: STAFF.axKarthik, at: "2026-11-05T08:00:00Z" },
  ),
  compare(
    [QC.hmStageCables, PR.hmStageCables, "2026-10-05T12:00:00Z"],
    [VQ.hmAudio, VQ.hmSound],
    ["Lowest unit price at 2.60 SGD per metre with 2-day delivery and net-30 terms."],
    { decision: "accepted", by: STAFF.hmWeiLing, at: "2026-10-06T08:00:00Z" },
  ),
  compare(
    [QC.hmStudioCables, PR.hmStudioCables, "2026-10-16T12:00:00Z"],
    [VQ.hmAudioStudio, VQ.hmSoundStudio],
    ["Lowest total price by 3.00 SGD with a 2-day delivery lead time."],
    { decision: "accepted", by: STAFF.hmWeiLing, at: "2026-10-17T08:00:00Z" },
  ),
  compare(
    [QC.hmRecitalCables, PR.hmRecitalCables, "2026-11-03T12:00:00Z"],
    [VQ.hmAudioRecital, VQ.hmSoundRecital],
    ["Lowest unit price and shortest 2-day lead time with standard net-30 terms."],
    { decision: "accepted", by: STAFF.hmWeiLing, at: "2026-11-04T08:00:00Z" },
  ),
];
