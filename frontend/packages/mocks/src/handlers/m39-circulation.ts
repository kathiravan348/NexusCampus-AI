import {
  HoldPlaceInputSchema,
  HoldSchema,
  LoanIssueInputSchema,
  LoanSchema,
  type Hold,
  type LibraryCopy,
  type Loan,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import { ApiFailure, ofTenant, tenantDate } from "../context";
import { mockDb } from "../db";
import {
  DAY_MS,
  addDays,
  field,
  insert,
  invalidBody,
  invalidFields,
  isActiveProfile,
  replace,
  writeKeys,
  writeM39,
  type WriteContext,
} from "./m39-write";
import { API_BASE, found } from "./route";

/**
 * M39 circulation writes (NEX-291, D106): issue (L2 outbox), return, renew, place and cancel holds. Staff with
 * `m39.circulation.manage` and an active staff profile act for any borrower; everyone else only for their own
 * learner / staff profile, so a guardian never renews or holds for a child (G-6). 422 bodies never echo the input.
 */

const MAX_LOAN_DAYS = 120;
const MAX_RENEWALS = 3;
const HOLD_READY_DAYS = 3;

function isOpenHold(hold: Hold): boolean {
  return hold.status === "waiting" || hold.status === "ready";
}

/** Moves the open holds behind `position` on a record one place up the queue. */
function closeGap(tenantId: string, recordId: string, position: number): void {
  for (const hold of ofTenant(mockDb.libraryHolds, tenantId)) {
    if (hold.recordId === recordId && isOpenHold(hold) && hold.position > position) {
      replace(mockDb.libraryHolds, hold, { ...hold, position: hold.position - 1 });
    }
  }
}

/** Makes the first waiting hold on a record ready for collection; false when nobody waits. */
function readyNextHold(tenantId: string, recordId: string, now: Date): boolean {
  const next = ofTenant(mockDb.libraryHolds, tenantId)
    .filter((hold) => hold.recordId === recordId && hold.status === "waiting")
    .sort((a, b) => a.position - b.position)[0];
  if (!next) return false;
  const readyUntil = new Date(now.getTime() + HOLD_READY_DAYS * DAY_MS).toISOString();
  replace(mockDb.libraryHolds, next, { ...next, status: "ready", readyUntil });
  return true;
}

function setCopyStatus(copy: LibraryCopy, status: LibraryCopy["status"]): void {
  replace(mockDb.libraryCopies, copy, { ...copy, status });
}

function tenantCopy(tenantId: string, copyId: string | undefined): LibraryCopy {
  return found(ofTenant(mockDb.libraryCopies, tenantId).find((row) => row.id === copyId));
}

function issueLoan(ctx: WriteContext): Response {
  const { viewer, raw, today, now } = ctx;
  const { tenantId } = viewer;
  const copyId = LoanIssueInputSchema.shape.copyId.safeParse(field(raw, "copyId"));
  if (copyId.success) tenantCopy(tenantId, copyId.data);
  const key = ctx.key();
  const clientId = field(raw, "clientId");
  const saved = ofTenant(mockDb.libraryLoans, tenantId).find((row) => row.clientId === clientId);
  if (saved) return HttpResponse.json(saved, { status: 200 });

  const parsed = LoanIssueInputSchema.safeParse(raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  const copy = tenantCopy(tenantId, input.copyId);
  const borrower = ofTenant(mockDb.roleProfiles, tenantId).find(
    (row) => row.id === input.borrowerProfileId && isActiveProfile(row, today),
  );
  if (!borrower || (borrower.kind !== "learner" && borrower.kind !== "staff")) {
    return invalidFields(["borrowerProfileId"]);
  }
  if (input.dueOn < today || input.dueOn > addDays(today, MAX_LOAN_DAYS)) {
    return invalidFields(["dueOn"]);
  }

  const readyHold = ofTenant(mockDb.libraryHolds, tenantId).find(
    (row) =>
      row.recordId === copy.recordId &&
      row.borrowerProfileId === borrower.id &&
      row.status === "ready",
  );
  const onShelf = copy.status === "available" || (copy.status === "on_hold" && readyHold);
  if (!onShelf || ctx.staffId === null) throw new ApiFailure("conflict");

  const loan = LoanSchema.safeParse({
    ...input,
    id: `loan-${globalThis.crypto.randomUUID()}`,
    tenantId,
    borrowerKind: borrower.kind,
    issuedAt: now.toISOString(),
    renewals: 0,
    status: "active",
    returnedAt: null,
    issuedByStaffProfileId: ctx.staffId,
  });
  if (!loan.success) return invalidBody(loan.error);

  if (readyHold) {
    replace(mockDb.libraryHolds, readyHold, {
      ...readyHold,
      status: "fulfilled",
      readyUntil: null,
    });
    closeGap(tenantId, readyHold.recordId, readyHold.position);
    // Lent a shelf copy instead: the copy kept for this borrower passes to the next hold or is freed.
    const kept = ofTenant(mockDb.libraryCopies, tenantId).find(
      (row) => row.recordId === copy.recordId && row.status === "on_hold" && row.id !== copy.id,
    );
    if (copy.status === "available" && kept && !readyNextHold(tenantId, copy.recordId, now)) {
      setCopyStatus(kept, "available");
    }
  }
  setCopyStatus(copy, "on_loan");
  return HttpResponse.json(insert(mockDb.libraryLoans, loan.data, key), { status: 201 });
}

function visibleLoan(ctx: WriteContext, loanId: unknown): Loan {
  return found(
    ofTenant(mockDb.libraryLoans, ctx.viewer.tenantId).find(
      (row) => row.id === loanId && ctx.borrowers.has(row.borrowerProfileId),
    ),
  );
}

function returnLoan(ctx: WriteContext, loanId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const loan = visibleLoan(ctx, loanId);
  const key = ctx.key();
  if (writeKeys.get(loan)?.has(key)) return HttpResponse.json(loan);
  if (loan.status !== "active" && loan.status !== "overdue") throw new ApiFailure("conflict");

  const returned = LoanSchema.safeParse({
    ...loan,
    status: "returned",
    returnedAt: ctx.now.toISOString(),
  });
  if (!returned.success) throw new ApiFailure("conflict");
  const copy = ofTenant(mockDb.libraryCopies, tenantId).find((row) => row.id === loan.copyId);
  if (copy) {
    setCopyStatus(copy, readyNextHold(tenantId, copy.recordId, ctx.now) ? "on_hold" : "available");
  }
  return HttpResponse.json(replace(mockDb.libraryLoans, loan, returned.data, key));
}

function renewLoan(ctx: WriteContext, loanId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const loan = visibleLoan(ctx, loanId);
  const key = ctx.key();
  if (writeKeys.get(loan)?.has(key)) return HttpResponse.json(loan);
  if (loan.status !== "active" || loan.renewals >= MAX_RENEWALS) throw new ApiFailure("conflict");
  const copy = ofTenant(mockDb.libraryCopies, tenantId).find((row) => row.id === loan.copyId);
  const someoneWaits = ofTenant(mockDb.libraryHolds, tenantId).some(
    (row) => row.recordId === copy?.recordId && row.status === "waiting",
  );
  if (someoneWaits) throw new ApiFailure("conflict");

  const issuedOn = tenantDate(tenantId, loan.issuedAt);
  const totalDays = (Date.parse(loan.dueOn) - Date.parse(issuedOn)) / DAY_MS;
  const length = Math.max(1, Math.round(totalDays / (loan.renewals + 1)));
  const renewed = LoanSchema.parse({
    ...loan,
    renewals: loan.renewals + 1,
    dueOn: addDays(loan.dueOn, length),
  });
  return HttpResponse.json(replace(mockDb.libraryLoans, loan, renewed, key));
}

function placeHold(ctx: WriteContext): Response {
  const { viewer, raw, today } = ctx;
  const { tenantId } = viewer;
  const recordId = HoldPlaceInputSchema.shape.recordId.safeParse(field(raw, "recordId"));
  const records = ofTenant(mockDb.catalogueRecords, tenantId);
  if (recordId.success) found(records.find((row) => row.id === recordId.data));
  const borrowerId = HoldPlaceInputSchema.shape.borrowerProfileId.safeParse(
    field(raw, "borrowerProfileId"),
  );
  if (borrowerId.success && !ctx.borrowers.has(borrowerId.data)) throw new ApiFailure("not_found");
  const key = ctx.key();
  const holds = ofTenant(mockDb.libraryHolds, tenantId);
  const saved = holds.find((row) => writeKeys.get(row)?.has(key));
  if (saved) return HttpResponse.json(saved);

  const parsed = HoldPlaceInputSchema.safeParse(raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  const record = found(records.find((row) => row.id === input.recordId));
  const borrower = ofTenant(mockDb.roleProfiles, tenantId).find(
    (row) => row.id === input.borrowerProfileId,
  );
  if (!borrower || !isActiveProfile(borrower, today)) return invalidFields(["borrowerProfileId"]);

  const queue = holds.filter((row) => row.recordId === record.id && isOpenHold(row));
  const onShelf = ofTenant(mockDb.libraryCopies, tenantId).some(
    (row) => row.recordId === record.id && row.status === "available",
  );
  const alreadyQueued = queue.some((row) => row.borrowerProfileId === borrower.id);
  if (record.digitalAccess !== null || onShelf || alreadyQueued) throw new ApiFailure("conflict");

  const hold = HoldSchema.parse({
    ...input,
    id: `hold-${globalThis.crypto.randomUUID()}`,
    tenantId,
    placedAt: ctx.now.toISOString(),
    position: queue.length + 1,
    status: "waiting",
    readyUntil: null,
  });
  return HttpResponse.json(insert(mockDb.libraryHolds, hold, key), { status: 201 });
}

function cancelHold(ctx: WriteContext, holdId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const hold = found(
    ofTenant(mockDb.libraryHolds, tenantId).find(
      (row) => row.id === holdId && ctx.borrowers.has(row.borrowerProfileId),
    ),
  );
  const key = ctx.key();
  if (writeKeys.get(hold)?.has(key)) return HttpResponse.json(hold);
  if (!isOpenHold(hold)) throw new ApiFailure("conflict");

  const cancelled = HoldSchema.parse({ ...hold, status: "cancelled", readyUntil: null });
  replace(mockDb.libraryHolds, hold, cancelled, key);
  closeGap(tenantId, hold.recordId, hold.position);
  if (hold.status === "ready") {
    const copy = ofTenant(mockDb.libraryCopies, tenantId).find(
      (row) => row.recordId === hold.recordId && row.status === "on_hold",
    );
    if (copy && !readyNextHold(tenantId, hold.recordId, ctx.now)) setCopyStatus(copy, "available");
  }
  return HttpResponse.json(cancelled);
}

export const m39CirculationHandlers = [
  http.post(`*${API_BASE}/loans`, ({ request }) => writeM39(request, true, issueLoan)),
  http.post(`*${API_BASE}/loans/:id/return`, ({ request, params }) =>
    writeM39(request, true, (ctx) => returnLoan(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/loans/:id/renew`, ({ request, params }) =>
    writeM39(request, false, (ctx) => renewLoan(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/holds`, ({ request }) => writeM39(request, false, placeHold)),
  http.post(`*${API_BASE}/holds/:id/cancel`, ({ request, params }) =>
    writeM39(request, false, (ctx) => cancelHold(ctx, params["id"])),
  ),
];
