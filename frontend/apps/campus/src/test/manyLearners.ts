import { TENANT, mockDb } from "@nexus/mocks";

/** Adds 120 learners "Many 0" to "Many 119" to Riverside, more than a plain drop-down holds. */
export function manyLearners() {
  const base = mockDb.learners.find((row) => row.tenantId === TENANT.riverside)!;
  const person = mockDb.people.find((row) => row.id === base.personId)!;
  for (let n = 0; n < 120; n++) {
    mockDb.people.push({
      ...person,
      id: `per-m${n}`,
      legalName: `Many ${n}`,
      preferredName: null,
    });
    mockDb.learners.push({
      ...base,
      id: `lrn-m${n}`,
      personId: `per-m${n}`,
      learnerNumber: `M-${n}`,
    });
  }
}
