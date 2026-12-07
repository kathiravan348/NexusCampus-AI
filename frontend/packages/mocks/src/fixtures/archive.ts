import type { ArchiveRecord, ArchiveRecordVersion } from "@nexus/contracts";
import { STAFF_EMPLOYMENTS } from "./hr";
import { INSTITUTION, TENANT } from "./ids";
import { CLASS_GROUP, LEARNER } from "./ids-stage3";
import { COURSE_SPACE } from "./ids-stage4-learning";
import { STAFF_EMPLOYMENT as STAFF } from "./ids-stage5-people";
import {
  ARCHIVE_FILE as FILE,
  ARCHIVE_RECORD as RECORD,
  ARCHIVE_RECORD_VERSION as VERSION,
} from "./ids-stage5-returns";
import { CREATED_AT, INSTITUTIONS, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;

function employment(id: string) {
  const row = STAFF_EMPLOYMENTS.find((staff) => staff.id === id);
  if (!row) throw new Error(`Missing employment ${id}`);
  return row;
}

function institutionFor(tenantId: string) {
  const row = INSTITUTIONS.find((inst) => inst.tenantId === tenantId);
  if (!row) throw new Error(`Missing institution for ${tenantId}`);
  return row;
}

function digest(seq: number): string {
  return seq.toString(16).padStart(64, "0");
}

interface RecordSpec {
  id: string;
  tenantId: string;
  kind: ArchiveRecord["kind"];
  title: string;
  subject: ArchiveRecord["subject"];
  sourceModule: string;
  currentVersion: number;
  retentionState: ArchiveRecord["retentionState"];
  retainUntil?: string;
  legalHoldNote?: string;
}

function record(spec: RecordSpec): ArchiveRecord {
  const legalHold = spec.legalHoldNote !== undefined;
  return {
    id: spec.id,
    tenantId: spec.tenantId,
    institutionId: institutionFor(spec.tenantId).id,
    kind: spec.kind,
    title: spec.title,
    subject: spec.subject,
    sourceModule: spec.sourceModule,
    currentVersion: spec.currentVersion,
    retentionState: spec.retentionState,
    retainUntil: spec.retainUntil ?? null,
    legalHold,
    legalHoldNote: spec.legalHoldNote ?? null,
    ...stamps,
  };
}

const lsReturn = record({
  id: RECORD.lsStatutoryReturn,
  tenantId: TENANT.littleSteps,
  kind: "statutory_return",
  title: "Early Childhood Annual Return 2026-27 Term 1",
  subject: { entity: "institution", id: INSTITUTION.littleSteps },
  sourceModule: "M88",
  currentVersion: 1,
  retentionState: "archived",
  retainUntil: "2027-03-31",
});

const lsRegister = record({
  id: RECORD.lsRegister,
  tenantId: TENANT.littleSteps,
  kind: "register",
  title: "Seedlings Attendance Register 2026-27 Term 1",
  subject: { entity: "other", id: CLASS_GROUP.lsSeedlings },
  sourceModule: "M17",
  currentVersion: 2,
  retentionState: "active",
});

const rvTranscript = record({
  id: RECORD.rvTranscript,
  tenantId: TENANT.riverside,
  kind: "transcript",
  title: "Academic Transcript 2026-27 Autumn",
  subject: { entity: "learner", id: LEARNER.rvOliver },
  sourceModule: "M21",
  currentVersion: 3,
  retentionState: "archived",
  legalHoldNote: "Preserved pending external examination board review.",
});

const rvMinutes = record({
  id: RECORD.rvMinutes,
  tenantId: TENANT.riverside,
  kind: "minutes",
  title: "Governing Committee Autumn Minutes 2026",
  subject: null,
  sourceModule: "M90",
  currentVersion: 1,
  retentionState: "archived",
  retainUntil: "2027-07-21",
});

const nbCertificate = record({
  id: RECORD.nbCertificate,
  tenantId: TENANT.northbridge,
  kind: "certificate",
  title: "Course Completion Certificate CS101 Fall 2026",
  subject: { entity: "course", id: COURSE_SPACE.nbCs101 },
  sourceModule: "M45",
  currentVersion: 2,
  retentionState: "active",
});

const axStaff = record({
  id: RECORD.axStaffRecord,
  tenantId: TENANT.apex,
  kind: "staff_record",
  title: "Faculty Employment Verification Dossier 2026-27",
  subject: { entity: "staff", id: employment(STAFF.axSuresh).staffProfileId },
  sourceModule: "M47",
  currentVersion: 1,
  retentionState: "archived",
  retainUntil: "2027-06-30",
  legalHoldNote: "Retained during contract notice settlement period.",
});

const hmOther = record({
  id: RECORD.hmOtherShredded,
  tenantId: TENANT.harmony,
  kind: "other",
  title: "Temporary Workshop Intake Pack 2026",
  subject: { entity: "learner", id: LEARNER.hmEthan },
  sourceModule: "M15",
  currentVersion: 1,
  retentionState: "crypto_shredded",
  retainUntil: "2026-10-31",
});

export const ARCHIVE_RECORDS: readonly ArchiveRecord[] = [
  lsReturn,
  lsRegister,
  rvTranscript,
  rvMinutes,
  nbCertificate,
  axStaff,
  hmOther,
];

function version(
  key: keyof typeof VERSION,
  target: ArchiveRecord,
  file: readonly [version: number, seq: number, sizeBytes: number, mediaType: string],
  reason: ArchiveRecordVersion["reason"],
  recordedBy: string,
  createdAt: string,
  correctionNote: string | null = null,
): ArchiveRecordVersion {
  const ver = file[0];
  return {
    id: VERSION[key],
    tenantId: target.tenantId,
    recordId: target.id,
    version: ver,
    fileId: FILE[key],
    sha256: digest(file[1]),
    sizeBytes: file[2],
    mediaType: file[3],
    reason,
    correctionNote,
    supersedesVersion: ver === 1 ? null : ver - 1,
    recordedByStaffProfileId: employment(recordedBy).staffProfileId,
    createdAt,
  };
}

export const ARCHIVE_RECORD_VERSIONS: readonly ArchiveRecordVersion[] = [
  version(
    "lsReturnV1",
    lsReturn,
    [1, 1, 48_200, "application/zip"],
    "initial",
    STAFF.lsPriya,
    "2026-10-05T09:10:00Z",
  ),
  version(
    "lsRegisterV1",
    lsRegister,
    [1, 2, 12_400, "text/csv"],
    "initial",
    STAFF.lsArjun,
    "2026-09-30T11:00:00Z",
  ),
  version(
    "lsRegisterV2",
    lsRegister,
    [2, 3, 12_480, "text/csv"],
    "correction",
    STAFF.lsPriya,
    "2026-10-02T10:15:00Z",
    "Corrected term total column after late mark reconciliation.",
  ),
  version(
    "rvTranscriptV1",
    rvTranscript,
    [1, 4, 84_500, "application/pdf"],
    "initial",
    STAFF.rvTom,
    "2026-10-10T09:00:00Z",
  ),
  version(
    "rvTranscriptV2",
    rvTranscript,
    [2, 5, 85_120, "application/pdf"],
    "correction",
    STAFF.rvHelen,
    "2026-10-14T14:20:00Z",
    "Updated mathematics grade code following moderation review.",
  ),
  version(
    "rvTranscriptV3",
    rvTranscript,
    [3, 6, 86_040, "application/pdf"],
    "reissue",
    STAFF.rvHelen,
    "2026-10-18T16:00:00Z",
    "Reissued sealed copy with updated institution seal.",
  ),
  version(
    "rvMinutesV1",
    rvMinutes,
    [1, 7, 62_300, "application/pdf"],
    "initial",
    STAFF.rvHelen,
    "2026-10-22T15:30:00Z",
  ),
  version(
    "nbCertificateV1",
    nbCertificate,
    [1, 8, 91_200, "application/pdf"],
    "initial",
    STAFF.nbElena,
    "2026-10-12T13:00:00Z",
  ),
  version(
    "nbCertificateV2",
    nbCertificate,
    [2, 9, 92_450, "application/pdf"],
    "reissue",
    STAFF.nbRobert,
    "2026-10-21T16:45:00Z",
    "Reissued after accreditation template update.",
  ),
  version(
    "axStaffV1",
    axStaff,
    [1, 10, 54_800, "application/pdf"],
    "initial",
    STAFF.axKarthik,
    "2026-10-15T07:30:00Z",
  ),
  version(
    "hmOtherV1",
    hmOther,
    [1, 11, 31_600, "application/pdf"],
    "initial",
    STAFF.hmWeiLing,
    "2026-09-15T06:00:00Z",
  ),
];
