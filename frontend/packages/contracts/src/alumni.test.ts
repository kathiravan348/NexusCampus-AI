import { describe, expect, it } from "vitest";
import {
  AlumniEventSchema,
  AlumnusSchema,
  AppealDraftSchema,
  CampaignSchema,
  DonationSchema,
  DonorSegmentSchema,
  EndowmentFundSchema,
  type AlumniEvent,
  type Alumnus,
  type AppealDraft,
  type Campaign,
  type Donation,
  type DonorSegment,
  type EndowmentFund,
} from "./alumni";

type Schema = { parse: (v: unknown) => unknown; safeParse: (v: unknown) => { success: boolean } };

const alumnus: Alumnus = {
  id: "al-1",
  tenantId: "ten-hm",
  personId: "per-hm-old-1",
  learnerId: "lrn-2015-44",
  name: "Arjun Menon",
  graduationYear: 2015,
  programmeId: "prg-btech-cse",
  email: "arjun.menon@example.com",
  phone: "+919876543210",
  consentToContact: true,
  consentAt: "2026-06-01T04:00:00Z",
  city: "Bengaluru",
  country: "IN",
  employer: "Nilgiri Software Labs",
  status: "active",
  createdAt: "2026-05-01T04:00:00Z",
  updatedAt: "2026-06-01T04:00:00Z",
};

const event: AlumniEvent = {
  id: "ae-1",
  tenantId: "ten-hm",
  title: "Class of 2015 reunion",
  mode: "hybrid",
  startsAt: "2027-01-23T11:00:00Z",
  endsAt: "2027-01-23T16:00:00Z",
  venue: "Main auditorium",
  capacity: 300,
  status: "published",
  createdAt: "2026-11-01T04:00:00Z",
};

const fund: EndowmentFund = {
  id: "ef-1",
  tenantId: "ten-hm",
  name: "First-generation learner scholarship fund",
  purpose: "Scholarships for learners who are the first in their family at university.",
  restricted: true,
  currency: "INR",
  corpus: 2_500_000_000,
  createdAt: "2025-04-01T04:00:00Z",
};

const campaign: Campaign = {
  id: "cp-1",
  tenantId: "ten-hm",
  title: "Scholarships 2027",
  fundId: "ef-1",
  goal: 500_000_000,
  currency: "INR",
  startsOn: "2026-12-01",
  endsOn: "2027-03-31",
  status: "live",
  createdAt: "2026-11-15T04:00:00Z",
  updatedAt: "2026-12-01T04:00:00Z",
};

const online: Donation = {
  id: "dn-1",
  tenantId: "ten-hm",
  alumnusId: "al-1",
  donorName: null,
  campaignId: "cp-1",
  fundId: "ef-1",
  amount: 2_500_000,
  currency: "INR",
  method: "online",
  providerReference: "pay_Nx81kQ2",
  anonymous: false,
  receiptNumber: "RCPT-2026-0001",
  receivedAt: "2026-12-05T06:00:00Z",
  refundedAt: null,
  refundEntryId: null,
};

const segment: DonorSegment = {
  id: "ds-1",
  tenantId: "ten-hm",
  name: "Regular givers, classes of 2010–2016",
  aiGenerated: true,
  alumnusIds: ["al-1", "al-7", "al-12"],
  reasons: ["Gave in each of the last three campaigns", "Attended a reunion this year"],
  decision: "accepted",
  decidedByStaffProfileId: "sp-advancement",
  decidedAt: "2026-12-03T05:00:00Z",
  createdAt: "2026-12-02T05:00:00Z",
};

const draft: AppealDraft = {
  id: "ad-1",
  tenantId: "ten-hm",
  campaignId: "cp-1",
  locale: "en-IN",
  subject: "Help a first-generation learner start university",
  body: "Last year your gift helped twelve learners …",
  aiGenerated: true,
  reasons: ["Campaign goal and the fund's purpose"],
  decision: "pending",
  decidedByStaffProfileId: null,
  decidedAt: null,
  createdAt: "2026-12-02T06:00:00Z",
  sending: null,
};

const sent: AppealDraft = {
  ...draft,
  decision: "accepted",
  decidedByStaffProfileId: "sp-1",
  decidedAt: "2026-12-03T05:00:00Z",
  sending: {
    sentAt: "2026-12-03T06:00:00Z",
    sentByStaffProfileId: "sp-1",
    segmentId: null,
    recipients: 3,
    notReachable: 1,
    delivered: 2,
    failed: 1,
  },
};

describe("alumni contracts accept the M70 records", () => {
  it.each<[string, Schema, unknown]>([
    ["an alumnus who consented", AlumnusSchema, alumnus],
    [
      "an unsubscribed alumnus",
      AlumnusSchema,
      { ...alumnus, id: "al-2", status: "unsubscribed", consentToContact: false, consentAt: null },
    ],
    ["a hybrid event", AlumniEventSchema, event],
    ["a restricted fund", EndowmentFundSchema, fund],
    ["a live campaign", CampaignSchema, campaign],
    ["an online donation from an alumnus", DonationSchema, online],
    [
      "an anonymous cheque from a non-alumnus",
      DonationSchema,
      {
        ...online,
        id: "dn-2",
        alumnusId: null,
        donorName: "Lakshmi Family Trust",
        method: "cheque",
        providerReference: null,
        anonymous: true,
      },
    ],
    ["an accepted segment", DonorSegmentSchema, segment],
    ["a pending appeal draft", AppealDraftSchema, draft],
    ["a sent appeal", AppealDraftSchema, sent],
  ])("accepts %s", (_label, schema, value) => {
    expect(schema.parse(value)).toEqual(value);
  });
});

describe("alumni contracts reject unsafe records", () => {
  it.each<[string, Schema, Record<string, unknown>]>([
    ["a card number on a donation", DonationSchema, { ...online, cardNumber: "4111" }],
    ["consent without consentAt", AlumnusSchema, { ...alumnus, consentAt: null }],
    ["a deceased alumnus with consent", AlumnusSchema, { ...alumnus, status: "deceased" }],
    [
      "an in-person event without venue",
      AlumniEventSchema,
      { ...event, mode: "in_person", venue: null },
    ],
    ["a campaign ending first", CampaignSchema, { ...campaign, endsOn: "2026-11-30" }],
    ["a refund entry without a refund", DonationSchema, { ...online, refundEntryId: "je-1" }],
    ["a sent draft nobody approved", AppealDraftSchema, { ...sent, decision: "rejected" }],
    [
      "more people reached than written to",
      AppealDraftSchema,
      { ...sent, sending: { ...sent.sending, delivered: 3 } },
    ],
    ["a zero donation", DonationSchema, { ...online, amount: 0 }],
    ["online without reference", DonationSchema, { ...online, providerReference: null }],
    ["cash with a reference", DonationSchema, { ...online, method: "cash" }],
    ["both alumnus and donor name", DonationSchema, { ...online, donorName: "Arjun Menon" }],
    ["duplicate segment alumni", DonorSegmentSchema, { ...segment, alumnusIds: ["al-1", "al-1"] }],
    ["6 reasons", AppealDraftSchema, { ...draft, reasons: Array(6).fill("Goal") }],
    [
      "a decided draft without decider",
      AppealDraftSchema,
      { ...draft, decision: "accepted", decidedAt: "2026-12-03T06:00:00Z" },
    ],
    ["aiGenerated false", DonorSegmentSchema, { ...segment, aiGenerated: false }],
  ])("rejects %s", (_label, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});
