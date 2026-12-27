import {
  CERTIFICATE_TEMPLATE,
  CertificateContentSchema,
  CertificateInputSchema,
  IssuedDocumentSchema,
  type Address,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, tenantDate } from "../context";
import { mockDb as db } from "../db";
import { allowedAt } from "./m02Granting";
import { invalid } from "./m15Writes";
import { activeStaffId, clash } from "./m18Setup";
import { found } from "./route";
import { appendAudit, json, newId, readBody, writeRoute } from "./write";

export const ISSUE = "m23.documents.issue";
export const LEARNER_READ = "m13.learner.read";
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const addressLines = (address: Address) =>
  [
    address.line1,
    address.line2,
    [address.city, address.postalCode].filter(Boolean).join(" "),
    address.region,
  ].filter((line): line is string => !!line);

function nextNumber(tenantId: string, year: string) {
  const prefix = `CERT-${year}-`;
  const used = ofTenant(db.issuedDocuments, tenantId)
    .filter((row) => row.number.startsWith(prefix))
    .map((row) => Number(row.number.slice(prefix.length)) || 0);
  return prefix + String(Math.max(0, ...used) + 1).padStart(5, "0");
}

/** Paid on the invoices of the year, less paid refunds, per currency. */
function paidIn(learnerId: string, year: { startsOn: string; endsOn: string }) {
  const invoices = db.feeInvoices.filter(
    (row) =>
      row.learnerId === learnerId &&
      row.status !== "void" &&
      row.issuedOn >= year.startsOn &&
      row.issuedOn <= year.endsOn,
  );
  const totals = new Map<string, number>();
  for (const row of invoices) {
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + row.paid);
  }
  const ours = new Set(invoices.map((row) => row.id));
  for (const payment of db.feePayments) {
    if (!payment.invoiceIds.some((id) => ours.has(id))) continue;
    for (const refund of db.feeRefunds) {
      if (refund.paymentId !== payment.id || refund.status !== "paid") continue;
      if (!payment.invoiceIds.every((id) => ours.has(id))) clash("kind", "Shared refund");
      totals.set(payment.currency, (totals.get(payment.currency) ?? 0) - refund.amount);
    }
  }
  return [...totals]
    .filter(([, amount]) => amount > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => ({ currency, amount }));
}

/** `POST /issued-documents` (NEX-814, D323), as `m22/issue.py`. */
export const m23IssueHandler = writeRoute(
  "post",
  "/issued-documents",
  { module: "M23", permission: ISSUE },
  async ({ viewer, request }) => {
    const input = await readBody(request, CertificateInputSchema);
    const { kind } = input;
    activeStaffId(viewer);
    const learner = found(
      ofTenant(db.learners, viewer.tenantId).find((row) => row.id === input.learnerId),
    );
    const may = (right: string) =>
      allowedAt(viewer, right, learner.institutionId, learner.campusId);
    if (!may(ISSUE) || !may(LEARNER_READ)) throw new ApiFailure("not_found");
    if (kind === "fee" && !may("m18.fees.read")) throw new ApiFailure("forbidden");
    const placement = db.enrolments
      .filter((row) => row.learnerId === learner.id && row.academicYearId === input.academicYearId)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
    const year = db.calendars.find((row) => row.id === input.academicYearId);
    if (!placement || !year) invalid("academicYearId", "The learner has no class in this year");
    if (kind === "bonafide" && learner.leftOn) clash("learnerId", "The learner has left");
    if (kind === "transfer" && !learner.leftOn) clash("learnerId", "The learner has not left");
    const finished = learner.status === "graduated" || learner.status === "alumni";
    if (kind === "completion" && placement.status !== "completed" && !finished) {
      clash("academicYearId", "The learner has not completed this year");
    }
    const taken = ofTenant(db.issuedDocuments, viewer.tenantId).some(
      (row) => row.learnerId === learner.id && row.kind === "transfer" && !row.revoked,
    );
    if (kind === "transfer" && taken) clash("kind", "There is a valid transfer certificate");
    const paid = kind === "fee" ? paidIn(learner.id, year) : [];
    if (kind === "fee" && paid.length === 0) clash("academicYearId", "Nothing was paid");

    const person = found(db.people.find((row) => row.id === learner.personId));
    const institution = found(db.institutions.find((row) => row.id === learner.institutionId));
    const campus = db.campuses.find((row) => row.id === learner.campusId);
    const content = CertificateContentSchema.parse({
      institutionName: institution.name,
      campusName: campus?.name ?? null,
      address: campus ? addressLines(campus.address) : [],
      learnerName: person.legalName,
      learnerNumber: learner.learnerNumber,
      className: found(db.classGroups.find((row) => row.id === placement.classGroupId)).name,
      academicYear: year.academicYear,
      admittedOn: learner.admissionDate,
      leftOn: learner.leftOn,
      dateOfBirth: kind === "transfer" ? person.dateOfBirth : null,
      purpose: input.purpose,
      conduct: input.conduct,
      reason: input.reason,
      paid,
    });
    const today = tenantDate(viewer.tenantId);
    const code = crypto.getRandomValues(new Uint8Array(12));
    const document = IssuedDocumentSchema.parse({
      id: newId("doc"),
      tenantId: viewer.tenantId,
      learnerId: learner.id,
      kind,
      number: nextNumber(viewer.tenantId, today.slice(0, 4)),
      templateId: CERTIFICATE_TEMPLATE,
      issuedOn: today,
      signatures: [],
      verificationCode: Array.from(code, (byte) => ALPHABET[byte % ALPHABET.length]).join(""),
      revoked: false,
      revokedReason: null,
    });
    // The list shows the newest document first.
    db.issuedDocuments.unshift(document);
    db.certificateContents.push({ documentId: document.id, content });
    await appendAudit(viewer, {
      module: "M23",
      action: "m23.issuedDocument.issued",
      targetType: "issuedDocument",
      targetId: document.id,
      fields: ["kind", "number", "content"],
    });
    return json(document, 201);
  },
);
