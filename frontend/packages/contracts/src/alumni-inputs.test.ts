import { describe, expect, it } from "vitest";
import {
  AlumnusInputSchema,
  AlumnusPatchSchema,
  AlumniEventInputSchema,
  CampaignInputSchema,
  OfflineDonationInputSchema,
  AppealDraftDecisionInputSchema,
} from "./alumni-inputs";

const alumnus = {
  personId: null,
  learnerId: null,
  name: "Sample Alumnus",
  graduationYear: 2020,
  programmeId: null,
  email: null,
  phone: null,
  city: null,
  country: null,
  employer: null,
};
const gift = {
  alumnusId: null,
  donorName: "Sample Donor",
  campaignId: null,
  fundId: null,
  amount: 12345,
  currency: "INR",
  method: "cash",
  anonymous: false,
  receiptNumber: null,
  receivedAt: "2025-01-01T00:00:00Z",
};

describe("M70 write inputs", () => {
  it("keeps consent and identity changes out of profile patches", () => {
    expect(AlumnusInputSchema.parse(alumnus)).toEqual(alumnus);
    expect(AlumnusInputSchema.safeParse({ ...alumnus, consentToContact: true }).success).toBe(
      false,
    );
    expect(AlumnusPatchSchema.safeParse({}).success).toBe(false);
    expect(AlumnusPatchSchema.safeParse({ learnerId: null }).success).toBe(false);
  });

  it("requires ordered dates and event venues", () => {
    const event = {
      title: "Reunion",
      mode: "in_person",
      startsAt: "2025-01-01T10:00:00Z",
      endsAt: "2025-01-01T11:00:00Z",
      venue: "Hall",
      capacity: 50,
    };
    expect(AlumniEventInputSchema.safeParse(event).success).toBe(true);
    expect(AlumniEventInputSchema.safeParse({ ...event, venue: null }).success).toBe(false);
    expect(AlumniEventInputSchema.safeParse({ ...event, endsAt: event.startsAt }).success).toBe(
      false,
    );
    expect(
      CampaignInputSchema.safeParse({
        title: "Campaign",
        fundId: null,
        goal: 100,
        currency: "INR",
        startsOn: "2025-02-01",
        endsOn: "2025-01-01",
      }).success,
    ).toBe(false);
  });

  it("accepts only offline gifts with one donor identity", () => {
    expect(OfflineDonationInputSchema.parse(gift)).toEqual(gift);
    for (const invalid of [
      { ...gift, method: "online" },
      { ...gift, cardNumber: "1234" },
      { ...gift, alumnusId: "alumnus-1" },
      { ...gift, donorName: null },
    ]) {
      expect(OfflineDonationInputSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("requires appeal content exactly when edited", () => {
    expect(AppealDraftDecisionInputSchema.safeParse({ decision: "accepted" }).success).toBe(true);
    expect(
      AppealDraftDecisionInputSchema.safeParse({ decision: "edited", subject: "Subject" }).success,
    ).toBe(false);
    expect(
      AppealDraftDecisionInputSchema.safeParse({ decision: "edited", subject: "S", body: "B" })
        .success,
    ).toBe(true);
    expect(
      AppealDraftDecisionInputSchema.safeParse({ decision: "rejected", body: "B" }).success,
    ).toBe(false);
  });
});
