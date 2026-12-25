import { ApplyInputSchema, AdmissionSavedSchema, DecisionInputSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, it, expect } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());
it("converts an enquiry only once, offers a seat from the waitlist and records the reply", async () => {
  const tenant = TENANT.littleSteps;
  const lead = mockDb.enquiries.find((e) => e.tenantId === tenant && e.status === "visit_booked")!;
  const group = mockDb.classGroups.find(
    (g) => g.tenantId === tenant && g.programId === lead.programId,
  )!;
  const form = mockDb.formDefinitions.find((f) => f.tenantId === tenant)!;
  form.entity = "application";
  form.published = true;
  group.capacity = 2000;
  function post(body: unknown, path = "") {
    return fetch("http://localhost/api/v1/applications" + path, {
      method: "POST",
      headers: {
        [MOCK_HEADER.tenant]: tenant,
        [MOCK_HEADER.user]: USER.lsPriya,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
  }
  const data = ApplyInputSchema.parse({
    enquiryId: lead.id,
    academicYearId: group.academicYearId,
    programId: lead.programId,
    formId: form.id,
    dateOfBirth: "2020-01-21",
    applicationNumber: "796A",
  });
  const response = await post(data);
  expect(response.status).toBe(201);
  const { id } = AdmissionSavedSchema.parse(await response.json());
  expect((await post(data)).status).toBe(409);
  const decide = (body: unknown) => post(DecisionInputSchema.parse(body), "/" + id + "/decision");
  expect((await decide({ action: "waitlist" })).status).toBe(200);
  expect((await decide({ action: "waitlist" })).status).toBe(409);
  const offer = await decide({ action: "offer", classGroupId: group.id, expiresOn: "2099-05-02" });
  expect(offer.status).toBe(200);
  const reply = { action: "accept", offerId: AdmissionSavedSchema.parse(await offer.json()).id };
  expect((await decide(reply)).status).toBe(200);
  expect((await decide(reply)).status).toBe(409);
  const place = (body: unknown) => post(body, "/" + id + "/placement");
  const base = { offerId: reply.offerId, classGroupId: group.id, confirmed: true };
  const enrol = {
    ...base,
    action: "enrol",
    expectedStatus: "accepted",
    effectiveFrom: mockDb.calendars.find((c) => c.id === group.academicYearId)!.startsOn,
    learnerNumber: "797",
  };
  expect((await place(enrol)).status).toBe(200);
  expect((await place(enrol)).status).toBe(409);
  const cancel = { ...base, action: "cancel", expectedStatus: "enrolled" };
  expect((await place(cancel)).status).toBe(200);
  expect((await place(cancel)).status).toBe(409);
  expect(mockDb.learners.find((l) => l.learnerNumber === "797")?.status).toBe("withdrawn");
});
