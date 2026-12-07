import type {
  GoodsReceipt,
  GoodsReceiptLine,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseThreeWayMatch,
  PurchaseThreeWayMatchLine,
  VendorInvoice,
} from "@nexus/contracts";
import { STAFF_EMPLOYMENT as S } from "./ids-stage5-people";
import {
  GOODS_RECEIPT as GR,
  PROCURE_FILE as F,
  PURCHASE_ORDER as P,
  PURCHASE_REQUISITION as R,
  VENDOR_INVOICE as VI,
  VENDOR_QUOTE as Q,
} from "./ids-stage5-procure";
import { INVENTORY_STORE as ST } from "./ids-stage5-stock";
import { PURCHASE_REQUISITIONS, staffProfileOf } from "./procurement";
import { VENDOR_QUOTES } from "./procurement-2";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

type OrderRef = readonly [id: string, number: string, reqId: string, quoteId: string];
interface OrderState {
  status: PurchaseOrder["status"];
  by?: string;
  at?: string;
  cancelReason?: string;
}

function order(
  [id, number, requisitionId, vendorQuoteId]: OrderRef,
  state: OrderState,
): PurchaseOrder {
  const req = PURCHASE_REQUISITIONS.find((row) => row.id === requisitionId);
  const quote = VENDOR_QUOTES.find((row) => row.id === vendorQuoteId);
  if (!req || !quote) throw new Error(`Missing req/quote for ${id}`);
  const lines: PurchaseOrderLine[] = req.lines.map((reqLine) => {
    const quoteLine = quote.lines.find((q) => q.lineNo === reqLine.lineNo);
    if (!quoteLine) throw new Error(`Missing quote line ${reqLine.lineNo} on ${vendorQuoteId}`);
    return {
      lineNo: reqLine.lineNo,
      stockItemId: reqLine.stockItemId,
      description: reqLine.description,
      quantity: reqLine.quantity,
      unitPrice: quoteLine.unitPrice,
    };
  });
  return {
    id,
    tenantId: req.tenantId,
    institutionId: req.institutionId,
    number,
    requisitionId,
    vendorId: quote.vendorId,
    vendorQuoteId,
    currency: req.currency,
    status: state.status,
    lines,
    totalAmount: lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0),
    issuedByStaffProfileId: state.by ? staffProfileOf(state.by).staffProfileId : null,
    issuedAt: state.at ?? null,
    cancelReason: state.cancelReason ?? null,
    ...stamps,
  };
}

export const PURCHASE_ORDERS: readonly PurchaseOrder[] = [
  order([P.lsArtSupplies, "PO-LS-001", R.lsArtSupplies, Q.lsCraft], {
    status: "closed",
    by: S.lsPriya,
    at: "2026-10-08T09:00:00Z",
  }),
  order([P.rvAutumnPaper, "PO-RV-001", R.rvAutumnPaper, Q.rvOffice], {
    status: "partially_received",
    by: S.rvHelen,
    at: "2026-10-06T09:00:00Z",
  }),
  order([P.nbLabSupplies, "PO-NB-001", R.nbLabSupplies, Q.nbLab], {
    status: "received",
    by: S.nbRobert,
    at: "2026-10-05T15:00:00Z",
  }),
  order([P.axExamPencils, "PO-AX-001", R.axExamPencils, Q.axStationery], {
    status: "received",
    by: S.axKarthik,
    at: "2026-10-07T09:00:00Z",
  }),
  order([P.axWinterPencils, "PO-AX-002", R.axWinterPencils, Q.axStationeryWinter], {
    status: "issued",
    by: S.axKarthik,
    at: "2026-11-05T09:00:00Z",
  }),
  order([P.hmStageCables, "PO-HM-001", R.hmStageCables, Q.hmAudio], {
    status: "received",
    by: S.hmWeiLing,
    at: "2026-10-06T09:00:00Z",
  }),
  order([P.hmStudioCables, "PO-HM-002", R.hmStudioCables, Q.hmAudioStudio], { status: "draft" }),
  order([P.hmRecitalCables, "PO-HM-003", R.hmRecitalCables, Q.hmAudioRecital], {
    status: "cancelled",
    by: S.hmWeiLing,
    at: "2026-11-04T09:00:00Z",
    cancelReason: "Winter showcase cabling deferred to the next calendar year.",
  }),
];

type ReceiptRef = readonly [id: string, poId: string, storeId: string, by: string];
type ReceiptMeta = readonly [receivedAt: string, fileId: string];
type ReceiptLineSpec = readonly [received: number, accepted: number, rejectionNote?: string];

function receipt(
  [id, purchaseOrderId, storeId, by]: ReceiptRef,
  [receivedAt, deliveryNoteFileId]: ReceiptMeta,
  specs: readonly ReceiptLineSpec[],
): GoodsReceipt {
  const po = PURCHASE_ORDERS.find((row) => row.id === purchaseOrderId);
  if (!po) throw new Error(`Missing purchase order ${purchaseOrderId}`);
  const lines: GoodsReceiptLine[] = specs.map(([receivedQuantity, acceptedQuantity, note], i) => ({
    lineNo: i + 1,
    receivedQuantity,
    acceptedQuantity,
    rejectionNote: note ?? null,
  }));
  return {
    id,
    tenantId: po.tenantId,
    purchaseOrderId,
    storeId,
    receivedByStaffProfileId: staffProfileOf(by).staffProfileId,
    receivedAt,
    lines,
    deliveryNoteFileId,
    createdAt: receivedAt,
  };
}

export const GOODS_RECEIPTS: readonly GoodsReceipt[] = [
  receipt(
    [GR.lsArtSupplies, P.lsArtSupplies, ST.lsMain, S.lsArjun],
    ["2026-10-12T10:00:00Z", F.deliveryLsArt],
    [
      [10, 10],
      [20, 20],
    ],
  ),
  receipt(
    [GR.rvAutumnPaper, P.rvAutumnPaper, ST.rvNorth, S.rvTom],
    ["2026-10-08T10:30:00Z", F.deliveryRvAutumn],
    [[26, 24, "Two reams arrived with water-damaged packaging."]],
  ),
  receipt(
    [GR.nbLabSupplies, P.nbLabSupplies, ST.nbMain, S.nbElena],
    ["2026-10-08T16:00:00Z", F.deliveryNbLab],
    [
      [10, 10],
      [30, 30],
    ],
  ),
  receipt(
    [GR.axExamPencils, P.axExamPencils, ST.axMain, S.axMeena],
    ["2026-10-10T10:00:00Z", F.deliveryAxExam],
    [[12, 12]],
  ),
  receipt(
    [GR.hmStageCables, P.hmStageCables, ST.hmMain, S.hmDaniel],
    ["2026-10-09T09:00:00Z", F.deliveryHmStage],
    [[50, 50]],
  ),
];

type InvoiceRef = readonly [id: string, poId: string, number: string, fileId: string];
type InvoiceTerms = readonly [invoiceDate: string, dueDate: string, subtotal: number, tax: number];
interface InvoiceState {
  status: VendorInvoice["status"];
  by?: string;
  at?: string;
  note?: string;
}

function invoice(
  [id, purchaseOrderId, invoiceNumber, fileId]: InvoiceRef,
  [invoiceDate, dueDate, subtotalAmount, taxAmount]: InvoiceTerms,
  state: InvoiceState,
): VendorInvoice {
  const po = PURCHASE_ORDERS.find((row) => row.id === purchaseOrderId);
  if (!po) throw new Error(`Missing purchase order ${purchaseOrderId}`);
  return {
    id,
    tenantId: po.tenantId,
    vendorId: po.vendorId,
    purchaseOrderId,
    invoiceNumber,
    invoiceDate,
    dueDate,
    currency: po.currency,
    subtotalAmount,
    taxAmount,
    totalAmount: subtotalAmount + taxAmount,
    fileId,
    status: state.status,
    approvedByStaffProfileId: state.by ? staffProfileOf(state.by).staffProfileId : null,
    approvedAt: state.at ?? null,
    rejectionNote: state.note ?? null,
    ...stamps,
  };
}

export const VENDOR_INVOICES: readonly VendorInvoice[] = [
  invoice(
    [VI.lsArtPaid, P.lsArtSupplies, "INV-KCS-1001", F.invoiceLsArtPaid],
    ["2026-10-13", "2026-11-12", 299000, 35880],
    { status: "paid", by: S.lsPriya, at: "2026-10-15T11:00:00Z" },
  ),
  invoice(
    [VI.rvPaperMismatch, P.rvAutumnPaper, "INV-YSS-204", F.invoiceRvPaperMismatch],
    ["2026-10-09", "2026-11-08", 18000, 3600],
    { status: "mismatch" },
  ),
  invoice(
    [VI.nbLabPriceMismatch, P.nbLabSupplies, "INV-HLS-401", F.invoiceNbLabPriceMismatch],
    ["2026-10-09", "2026-11-08", 29400, 2352],
    { status: "mismatch" },
  ),
  invoice(
    [VI.nbLabRejected, P.nbLabSupplies, "INV-HLS-401R", F.invoiceNbLabRejected],
    ["2026-10-10", "2026-11-09", 29400, 2352],
    { status: "rejected", note: "Detergent unit price exceeds the purchase order rate." },
  ),
  invoice(
    [VI.axExamApproved, P.axExamPencils, "INV-CES-301", F.invoiceAxExamApproved],
    ["2026-10-11", "2026-11-10", 144000, 17280],
    { status: "approved", by: S.axKarthik, at: "2026-10-13T10:00:00Z" },
  ),
  invoice(
    [VI.axWinterReceived, P.axWinterPencils, "INV-CES-302", F.invoiceAxWinterReceived],
    ["2026-11-06", "2026-12-06", 122000, 14640],
    { status: "received" },
  ),
  invoice(
    [VI.hmCableMatched, P.hmStageCables, "INV-SAG-501", F.invoiceHmCableMatched],
    ["2026-10-10", "2026-11-09", 13000, 1170],
    { status: "matched" },
  ),
];

function threeWayMatch(
  vendorInvoiceId: string,
  invoicedQuantities: readonly number[],
  result: PurchaseThreeWayMatch["result"],
  computedAt: string,
): PurchaseThreeWayMatch {
  const inv = VENDOR_INVOICES.find((row) => row.id === vendorInvoiceId);
  const po = inv ? PURCHASE_ORDERS.find((row) => row.id === inv.purchaseOrderId) : undefined;
  if (!inv || !po) throw new Error(`Missing invoice/PO for ${vendorInvoiceId}`);
  const receipts = GOODS_RECEIPTS.filter((row) => row.purchaseOrderId === po.id);
  const lines: PurchaseThreeWayMatchLine[] = po.lines.map((poLine, index) => {
    const acceptedQuantity = receipts.reduce(
      (sum, grn) =>
        sum + (grn.lines.find((l) => l.lineNo === poLine.lineNo)?.acceptedQuantity ?? 0),
      0,
    );
    const invoicedQuantity = invoicedQuantities[index];
    if (invoicedQuantity === undefined) throw new Error(`Missing qty for ${vendorInvoiceId}`);
    const orderedQuantity = poLine.quantity;
    return { lineNo: poLine.lineNo, orderedQuantity, acceptedQuantity, invoicedQuantity };
  });
  const receivedAmount = po.lines.reduce(
    (sum, poLine, index) => sum + (lines[index]?.acceptedQuantity ?? 0) * poLine.unitPrice,
    0,
  );
  return {
    purchaseOrderId: po.id,
    vendorInvoiceId,
    currency: po.currency,
    orderedAmount: po.totalAmount,
    receivedAmount,
    invoicedAmount: inv.subtotalAmount,
    lines,
    result,
    computedAt,
  };
}

export const PURCHASE_THREE_WAY_MATCHES: readonly PurchaseThreeWayMatch[] = [
  threeWayMatch(VI.lsArtPaid, [10, 20], "match", "2026-10-14T09:00:00Z"),
  threeWayMatch(VI.rvPaperMismatch, [40], "quantity_mismatch", "2026-10-09T14:00:00Z"),
  threeWayMatch(VI.nbLabPriceMismatch, [10, 30], "price_mismatch", "2026-10-09T18:00:00Z"),
  threeWayMatch(VI.axExamApproved, [12], "match", "2026-10-12T09:00:00Z"),
  threeWayMatch(VI.hmCableMatched, [50], "match", "2026-10-11T08:00:00Z"),
];
