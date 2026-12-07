import type { AidAward, AidDisbursement, AidRenewalCheck } from "@nexus/contracts";
import { AID_APPLICATIONS, AID_PROGRAMMES } from "./aid";
import { STAFF_EMPLOYMENTS } from "./hr";
import { FEE_INVOICE } from "./ids-stage3";
import {
  AID_APPLICATION,
  AID_AWARD,
  AID_DISBURSEMENT,
  AID_FILE,
  AID_RENEWAL_CHECK,
} from "./ids-stage5-aid";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import { CREATED_AT, UPDATED_AT } from "./tenants";

export * from "./aid-awards-2";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function staffProfileId(employmentId: string) {
  const row = STAFF_EMPLOYMENTS.find((item) => item.id === employmentId);
  if (!row) throw new Error(`Missing staff employment ${employmentId}`);
  return row.staffProfileId;
}

function applicationFor(id: string) {
  const row = AID_APPLICATIONS.find((item) => item.id === id);
  if (!row) throw new Error(`Missing aid application ${id}`);
  return row;
}

function programmeFor(id: string) {
  const row = AID_PROGRAMMES.find((item) => item.id === id);
  if (!row) throw new Error(`Missing aid programme ${id}`);
  return row;
}

function awardFor(id: string) {
  const row = AID_AWARDS.find((item) => item.id === id);
  if (!row) throw new Error(`Missing aid award ${id}`);
  return row;
}

type AwardBase = Pick<AidAward, "amount" | "status" | "offeredAt">;
type AwardExtras = Partial<Pick<AidAward, "respondedAt" | "awardLetterFileId" | "endReason">>;
type AwardDetails = AwardBase & AwardExtras & { offeredBy: string };

function award(id: string, applicationId: string, details: AwardDetails): AidAward {
  const app = applicationFor(applicationId);
  const programme = programmeFor(app.programmeId);
  return {
    id,
    tenantId: app.tenantId,
    programmeId: app.programmeId,
    applicationId,
    learnerId: app.learnerId,
    academicYearId: app.academicYearId,
    currency: programme.currency,
    amount: details.amount,
    status: details.status,
    offeredByStaffProfileId: staffProfileId(details.offeredBy),
    offeredAt: details.offeredAt,
    respondedAt: details.respondedAt ?? null,
    awardLetterFileId: details.awardLetterFileId ?? null,
    endReason: details.endReason ?? null,
    ...stamps,
  };
}

export const AID_AWARDS: readonly AidAward[] = [
  award(AID_AWARD.lsActive, AID_APPLICATION.lsApproved, {
    amount: 300_000,
    status: "active",
    offeredBy: STAFF.lsPriya,
    offeredAt: "2026-09-14T09:00:00Z",
    respondedAt: "2026-09-16T10:00:00Z",
    awardLetterFileId: AID_FILE.awdLsActive,
  }),
  award(AID_AWARD.rvSuspended, AID_APPLICATION.rvApprovedSuspended, {
    amount: 80_000,
    status: "suspended",
    offeredBy: STAFF.rvHelen,
    offeredAt: "2026-09-15T10:00:00Z",
    respondedAt: "2026-09-17T11:00:00Z",
    awardLetterFileId: AID_FILE.awdRvSuspended,
    endReason: "Suspended pending attendance review by the aid committee.",
  }),
  award(AID_AWARD.rvOffered, AID_APPLICATION.rvApprovedOffered, {
    amount: 90_000,
    status: "offered",
    offeredBy: STAFF.rvHelen,
    offeredAt: "2026-09-20T09:00:00Z",
  }),
  award(AID_AWARD.nbAccepted, AID_APPLICATION.nbApprovedAccepted, {
    amount: 200_000,
    status: "accepted",
    offeredBy: STAFF.nbRobert,
    offeredAt: "2026-09-12T14:00:00Z",
    respondedAt: "2026-09-15T16:00:00Z",
    awardLetterFileId: AID_FILE.awdNbAccepted,
  }),
  award(AID_AWARD.nbDeclined, AID_APPLICATION.nbApprovedDeclined, {
    amount: 150_000,
    status: "declined",
    offeredBy: STAFF.nbRobert,
    offeredAt: "2026-09-14T14:00:00Z",
    respondedAt: "2026-09-18T13:00:00Z",
  }),
  award(AID_AWARD.axEnded, AID_APPLICATION.axApprovedEnded, {
    amount: 250_000,
    status: "ended",
    offeredBy: STAFF.axKarthik,
    offeredAt: "2026-09-13T09:00:00Z",
    respondedAt: "2026-09-15T11:00:00Z",
    awardLetterFileId: AID_FILE.awdAxEnded,
    endReason: "Batch term completed and full grant disbursed.",
  }),
  award(AID_AWARD.hmActive, AID_APPLICATION.hmApprovedActive, {
    amount: 60_000,
    status: "active",
    offeredBy: STAFF.hmWeiLing,
    offeredAt: "2026-09-14T07:00:00Z",
    respondedAt: "2026-09-16T08:30:00Z",
    awardLetterFileId: AID_FILE.awdHmActive,
  }),
];

type RenewalBase = Pick<AidRenewalCheck, "gpa" | "attendancePercent" | "result">;
type RenewalExtras = Partial<Pick<AidRenewalCheck, "decidedAt" | "note">>;
type RenewalDetails = RenewalBase & RenewalExtras & { decidedBy?: string };

function renewalCheck(id: string, awardId: string, details: RenewalDetails): AidRenewalCheck {
  const row = awardFor(awardId);
  return {
    id,
    tenantId: row.tenantId,
    awardId,
    academicYearId: row.academicYearId,
    gpa: details.gpa,
    attendancePercent: details.attendancePercent,
    result: details.result,
    decidedByStaffProfileId: details.decidedBy ? staffProfileId(details.decidedBy) : null,
    decidedAt: details.decidedAt ?? null,
    note: details.note ?? null,
    ...stamps,
  };
}

export const AID_RENEWAL_CHECKS: readonly AidRenewalCheck[] = [
  renewalCheck(AID_RENEWAL_CHECK.lsMet, AID_AWARD.lsActive, {
    gpa: null,
    attendancePercent: 92,
    result: "met",
    decidedBy: STAFF.lsPriya,
    decidedAt: "2026-11-10T10:00:00Z",
  }),
  renewalCheck(AID_RENEWAL_CHECK.rvNotMet, AID_AWARD.rvSuspended, {
    gpa: null,
    attendancePercent: 72,
    result: "not_met",
    decidedBy: STAFF.rvHelen,
    decidedAt: "2026-11-12T14:00:00Z",
    note: "Attendance fell below the programme renewal threshold; referred for committee review.",
  }),
  renewalCheck(AID_RENEWAL_CHECK.nbPending, AID_AWARD.nbAccepted, {
    gpa: 3.8,
    attendancePercent: 94,
    result: "pending",
  }),
  renewalCheck(AID_RENEWAL_CHECK.axWaived, AID_AWARD.axEnded, {
    gpa: 7.25,
    attendancePercent: 88,
    result: "waived",
    decidedBy: STAFF.axKarthik,
    decidedAt: "2026-11-14T11:30:00Z",
    note: "One-term renewal waiver approved following documented medical absence.",
  }),
  renewalCheck(AID_RENEWAL_CHECK.hmMet, AID_AWARD.hmActive, {
    gpa: null,
    attendancePercent: 95,
    result: "met",
    decidedBy: STAFF.hmWeiLing,
    decidedAt: "2026-11-16T08:00:00Z",
    note: "Attendance criteria met for the current term.",
  }),
];

type DisbursementBase = Pick<AidDisbursement, "amount" | "method" | "status" | "scheduledOn">;
type DisbursementExtras = Partial<
  Pick<AidDisbursement, "feeInvoiceId" | "postedAt" | "reversalReason">
>;
type DisbursementDetails = DisbursementBase & DisbursementExtras;

function disbursement(id: string, awardId: string, details: DisbursementDetails): AidDisbursement {
  const row = awardFor(awardId);
  return {
    id,
    tenantId: row.tenantId,
    awardId,
    currency: row.currency,
    amount: details.amount,
    method: details.method,
    feeInvoiceId: details.feeInvoiceId ?? null,
    status: details.status,
    scheduledOn: details.scheduledOn,
    postedAt: details.postedAt ?? null,
    reversalReason: details.reversalReason ?? null,
    ...stamps,
  };
}

export const AID_DISBURSEMENTS: readonly AidDisbursement[] = [
  disbursement(AID_DISBURSEMENT.lsFeeCredit, AID_AWARD.lsActive, {
    amount: 300_000,
    method: "fee_credit",
    feeInvoiceId: FEE_INVOICE.ls[0],
    status: "posted",
    scheduledOn: "2026-10-01",
    postedAt: "2026-10-01T10:00:00Z",
  }),
  disbursement(AID_DISBURSEMENT.rvFeeCreditReversed, AID_AWARD.rvSuspended, {
    amount: 80_000,
    method: "fee_credit",
    feeInvoiceId: FEE_INVOICE.rv[0],
    status: "reversed",
    scheduledOn: "2026-10-05",
    postedAt: "2026-10-05T11:00:00Z",
    reversalReason: "Reversed while the award is suspended for attendance review.",
  }),
  disbursement(AID_DISBURSEMENT.nbFeeCreditScheduled, AID_AWARD.nbAccepted, {
    amount: 200_000,
    method: "fee_credit",
    feeInvoiceId: FEE_INVOICE.nb[0],
    status: "scheduled",
    scheduledOn: "2026-11-20",
  }),
  disbursement(AID_DISBURSEMENT.axBankTransfer, AID_AWARD.axEnded, {
    amount: 250_000,
    method: "bank_transfer",
    status: "posted",
    scheduledOn: "2026-10-10",
    postedAt: "2026-10-10T09:30:00Z",
  }),
  disbursement(AID_DISBURSEMENT.hmCheque, AID_AWARD.hmActive, {
    amount: 60_000,
    method: "cheque",
    status: "posted",
    scheduledOn: "2026-10-15",
    postedAt: "2026-10-15T08:00:00Z",
  }),
];
