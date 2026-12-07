import * as C from "@nexus/contracts";
import { expect, it } from "vitest";
import { CLASS_GROUPS } from "./academics";
import * as A from "./archive";
import { ACADEMIC_CALENDARS } from "./calendars";
import { COURSE_SPACES } from "./courses";
import { STAFF_EMPLOYMENTS } from "./hr";
import { TENANT } from "./ids";
import { LEARNERS } from "./learner-records";
import { ROLE_PROFILES } from "./role-profiles";
import * as R from "./statutory-returns";
import * as R2 from "./statutory-returns-2";
import { CAMPUSES, DEMO_TENANTS, INSTITUTIONS } from "./tenants";

type TenantRow = { tenantId: string; id: string };
type Parser = { safeParse(value: unknown): { error?: unknown } };

const sets: [string, Parser, readonly { id: string; tenantId?: string }[]][] = [
  ["statutory return packs", C.StatutoryReturnPackSchema, R.STATUTORY_RETURN_PACKS],
  ["statutory return runs", C.StatutoryReturnRunSchema, R.STATUTORY_RETURN_RUNS],
  ["statutory return issues", C.StatutoryReturnIssueSchema, R2.STATUTORY_RETURN_ISSUES],
  ["archive records", C.ArchiveRecordSchema, A.ARCHIVE_RECORDS],
  ["archive record versions", C.ArchiveRecordVersionSchema, A.ARCHIVE_RECORD_VERSIONS],
];

function ref<T extends TenantRow>(rows: readonly T[], id: string, tenantId: string): T {
  const row = rows.find((candidate) => candidate.id === id && candidate.tenantId === tenantId);
  if (!row) throw new Error(`Missing fixture reference ${id} in ${tenantId}`);
  return row;
}

function staffRef(id: string | null, tenantId: string) {
  if (id === null) return;
  const profile = ref(ROLE_PROFILES, id, tenantId);
  expect(profile.kind).toBe("staff");
  ref(INSTITUTIONS, profile.institutionId, tenantId);
  if (profile.campusId) {
    expect(ref(CAMPUSES, profile.campusId, tenantId).institutionId).toBe(profile.institutionId);
  }
  expect(
    STAFF_EMPLOYMENTS.some((row) => row.staffProfileId === id && row.tenantId === tenantId),
  ).toBe(true);
}

function entityRef(
  target: { entity: C.StatutoryReturnRecordEntity; id: string } | null,
  tenantId: string,
) {
  if (target === null) return;
  switch (target.entity) {
    case "learner":
      ref(LEARNERS, target.id, tenantId);
      return;
    case "staff":
      staffRef(target.id, tenantId);
      return;
    case "institution":
      ref(INSTITUTIONS, target.id, tenantId);
      return;
    case "course":
      ref(COURSE_SPACES, target.id, tenantId);
      return;
    case "other":
      ref(CLASS_GROUPS, target.id, tenantId);
      return;
  }
}

function unique(keys: readonly string[]) {
  expect(new Set(keys).size).toBe(keys.length);
}

function covers<T, K extends keyof T>(rows: readonly T[], key: K, expected: readonly T[K][]) {
  expect(new Set(rows.map((row) => row[key]))).toEqual(new Set(expected));
}

function datesInYear(tenantId: string, ...values: (string | null)[]) {
  const calendar = ACADEMIC_CALENDARS.find((row) => row.tenantId === tenantId);
  if (!calendar) throw new Error(`Missing calendar for ${tenantId}`);
  for (const value of values) {
    if (value === null) continue;
    const date = value.slice(0, 10);
    expect(date >= calendar.startsOn && date <= calendar.endsOn, `${tenantId}: ${date}`).toBe(true);
  }
}

it.each(sets)("%s parse, have unique IDs and contain no URLs or emails", (name, schema, rows) => {
  expect(rows.length).toBeGreaterThan(0);
  unique(rows.map((row) => row.id));
  for (const row of rows) {
    if (row.tenantId !== undefined) {
      expect(DEMO_TENANTS.some((tenant) => tenant.tenantId === row.tenantId)).toBe(true);
    }
    expect(schema.safeParse(row).error, row.id || name).toBeUndefined();
    expect(JSON.stringify(row), row.id || name).not.toMatch(/(?:[a-z][a-z\d+.-]*:\/\/|www\.|@)/i);
  }
});

it("covers every demo tenant and every M88 enum variant", () => {
  const allTenants = new Set(Object.values(TENANT));
  for (const [, , rows] of sets) {
    if (rows.every((row) => row.tenantId === undefined)) continue;
    expect(new Set(rows.map((row) => row.tenantId))).toEqual(allTenants);
  }

  for (const institution of INSTITUTIONS) {
    expect(
      R.STATUTORY_RETURN_PACKS.some(
        (pack) =>
          pack.demo &&
          pack.countryCode === institution.locale.country &&
          pack.institutionTypes.includes(institution.type),
      ),
      institution.id,
    ).toBe(true);
  }

  covers(R.STATUTORY_RETURN_RUNS, "status", C.StatutoryReturnRunStatusSchema.options);
  covers(R2.STATUTORY_RETURN_ISSUES, "severity", C.StatutoryReturnIssueSeveritySchema.options);
  covers(R2.STATUTORY_RETURN_ISSUES, "kind", C.StatutoryReturnIssueKindSchema.options);
  expect(
    new Set(
      R2.STATUTORY_RETURN_ISSUES.flatMap((row) => (row.recordRef ? [row.recordRef.entity] : [])),
    ),
  ).toEqual(new Set(C.StatutoryReturnRecordEntitySchema.options));
  expect(R2.STATUTORY_RETURN_ISSUES.some((row) => row.resolvedAt !== null)).toBe(true);
  expect(R2.STATUTORY_RETURN_ISSUES.some((row) => row.resolvedAt === null)).toBe(true);

  covers(A.ARCHIVE_RECORDS, "kind", C.ArchiveRecordKindSchema.options);
  covers(A.ARCHIVE_RECORDS, "retentionState", C.RetentionStateSchema.options);
  expect(
    new Set(A.ARCHIVE_RECORDS.flatMap((row) => (row.subject ? [row.subject.entity] : []))),
  ).toEqual(new Set(C.ArchiveRecordSubjectEntitySchema.options));
  expect(A.ARCHIVE_RECORDS.some((row) => row.legalHold)).toBe(true);
  expect(
    A.ARCHIVE_RECORDS.some((row) => row.retentionState === "crypto_shredded" && row.legalHold),
  ).toBe(false);
  covers(A.ARCHIVE_RECORD_VERSIONS, "reason", C.ArchiveRecordVersionReasonSchema.options);
});

it("links statutory return packs, runs and issues within each tenant", () => {
  unique(R.STATUTORY_RETURN_PACKS.map((pack) => pack.code));
  const outputFiles = R.STATUTORY_RETURN_RUNS.flatMap((run) =>
    run.outputFileId ? [run.outputFileId] : [],
  );
  unique(outputFiles);

  for (const run of R.STATUTORY_RETURN_RUNS) {
    const institution = ref(INSTITUTIONS, run.institutionId, run.tenantId);
    const pack = R.STATUTORY_RETURN_PACKS.find((candidate) => candidate.id === run.packId);
    expect(pack, run.id).toBeDefined();
    expect(pack?.countryCode).toBe(institution.locale.country);
    expect(pack?.institutionTypes).toContain(institution.type);
    staffRef(run.preparedByStaffProfileId, run.tenantId);
    staffRef(run.submittedByStaffProfileId, run.tenantId);
    datesInYear(run.tenantId, run.submittedAt);

    const openIssues = R2.STATUTORY_RETURN_ISSUES.filter(
      (row) => row.runId === run.id && row.resolvedAt === null,
    );
    expect(run.errorCount).toBe(openIssues.filter((row) => row.severity === "error").length);
    expect(run.warningCount).toBe(openIssues.filter((row) => row.severity === "warning").length);
  }

  for (const issue of R2.STATUTORY_RETURN_ISSUES) {
    const run = ref(R.STATUTORY_RETURN_RUNS, issue.runId, issue.tenantId);
    const pack = R.STATUTORY_RETURN_PACKS.find((candidate) => candidate.id === run.packId);
    expect(
      pack?.fields.some((field) => field.key === issue.fieldKey),
      issue.id,
    ).toBe(true);
    entityRef(issue.recordRef, issue.tenantId);
    staffRef(issue.resolvedByStaffProfileId, issue.tenantId);
    datesInYear(issue.tenantId, issue.createdAt, issue.resolvedAt);
    expect(issue.message).toContain(issue.fieldKey);
  }
});

it("links archive records and append-only version chains within each tenant", () => {
  const versionFiles = A.ARCHIVE_RECORD_VERSIONS.map((row) => row.fileId);
  unique(versionFiles);
  unique(A.ARCHIVE_RECORD_VERSIONS.map((row) => row.sha256));
  for (const fileId of versionFiles) {
    expect(fileId).toMatch(/^[^:/\\\s]+$/);
  }

  for (const record of A.ARCHIVE_RECORDS) {
    ref(INSTITUTIONS, record.institutionId, record.tenantId);
    entityRef(record.subject, record.tenantId);
    datesInYear(record.tenantId, record.retainUntil);

    const versions = A.ARCHIVE_RECORD_VERSIONS.filter((row) => row.recordId === record.id).sort(
      (left, right) => left.version - right.version,
    );
    expect(versions.length, record.id).toBe(record.currentVersion);
    versions.forEach((version, index) => {
      expect(version.tenantId).toBe(record.tenantId);
      expect(version.version).toBe(index + 1);
      if (index === 0) {
        expect(version.reason).toBe("initial");
        expect(version.supersedesVersion).toBeNull();
      } else {
        expect(version.supersedesVersion).toBe(index);
        expect(version.createdAt >= (versions[index - 1]?.createdAt ?? "")).toBe(true);
      }
      staffRef(version.recordedByStaffProfileId, version.tenantId);
      datesInYear(version.tenantId, version.createdAt);
    });
  }

  for (const version of A.ARCHIVE_RECORD_VERSIONS) {
    ref(A.ARCHIVE_RECORDS, version.recordId, version.tenantId);
  }
});
