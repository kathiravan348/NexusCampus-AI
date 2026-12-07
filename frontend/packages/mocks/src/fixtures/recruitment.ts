import type {
  Applicant,
  ApplicantCv,
  ApplicantRejectionReason,
  ApplicantSource,
  ApplicantStage,
  JobPost,
} from "@nexus/contracts";
import { TENANT } from "./ids";
import {
  APPLICANT as A,
  JOB_CHANNEL_EXTERNAL as EXT,
  JOB_POST as J,
  POSITION as P,
} from "./ids-stage5-people";
import { CREATED_AT, UPDATED_AT } from "./tenants";

const stamps = { createdAt: CREATED_AT, updatedAt: UPDATED_AT } as const;
const RV = TENANT.riverside;
const NB = TENANT.northbridge;
const demoChannel = (externalId: string) => [{ providerKey: "demo", externalId }];

export const JOB_POSTS: readonly JobPost[] = [
  {
    id: J.rvTeacher,
    tenantId: RV,
    positionId: P.rvTeacher,
    title: "Subject Teacher — Secondary",
    description: "Teach mathematics and general science across Years 7 to 10 at Riverside North.",
    closesOn: "2027-06-30",
    status: "published",
    publishedAt: "2026-09-05T09:00:00Z",
    channels: demoChannel(EXT.rvTeacher),
    aiDrafted: true,
    ...stamps,
  },
  {
    id: J.rvLabTech,
    tenantId: RV,
    positionId: P.rvLabTech,
    title: "Science Laboratory Technician",
    description: "Prepare practical science equipment and maintain lab safety checklists.",
    closesOn: "2027-05-31",
    status: "draft",
    publishedAt: null,
    channels: [],
    aiDrafted: false,
    ...stamps,
  },
  {
    id: J.nbLecturer,
    tenantId: NB,
    positionId: P.nbLecturer,
    title: "Lecturer in Computer Science",
    description: "Deliver undergraduate algorithms and systems courses and advise lab sections.",
    closesOn: "2027-04-30",
    status: "published",
    publishedAt: "2026-09-02T14:00:00Z",
    channels: demoChannel(EXT.nbLecturer),
    aiDrafted: true,
    ...stamps,
  },
  {
    id: J.nbVisiting,
    tenantId: NB,
    positionId: P.nbVisiting,
    title: "Visiting Research Fellow",
    description: "Co-teach graduate distributed systems seminars and mentor capstone teams.",
    closesOn: "2026-10-15",
    status: "closed",
    publishedAt: "2026-08-26T13:00:00Z",
    channels: demoChannel(EXT.nbVisiting),
    aiDrafted: false,
    ...stamps,
  },
];

const cv = (fileName: string, sizeBytes: number, hexPrefix: string): ApplicantCv => ({
  fileName,
  sizeBytes,
  sha256: hexPrefix.padEnd(64, "0"),
});

const app = (
  id: string,
  at: readonly [string, string, string],
  who: readonly [string, string, string | null],
  flow: readonly [ApplicantSource, ApplicantStage, ApplicantRejectionReason | null],
  file: ApplicantCv | null,
): Applicant => ({
  id,
  tenantId: at[0],
  jobPostId: at[1],
  retainUntil: at[2],
  fullName: who[0],
  email: `${who[1]}@applicants.example.edu`,
  phone: who[2],
  source: flow[0],
  stage: flow[1],
  rejectionReason: flow[2],
  cv: file,
  ...stamps,
});

const RV_RETAIN = "2027-07-21";
const NB_RETAIN = "2027-05-14";

/** Demo applicants (Riverside & Northbridge): fictional contacts, metadata-only CVs (D140). */
export const APPLICANTS: readonly Applicant[] = [
  app(
    A.rvClaire,
    [RV, J.rvTeacher, RV_RETAIN],
    ["Claire Foster", "claire.foster", "+919000000151"],
    ["direct", "applied", null],
    cv("claire-foster-cv.pdf", 184320, "a01"),
  ),
  app(
    A.rvSamir,
    [RV, J.rvTeacher, RV_RETAIN],
    ["Samir Kapoor", "samir.kapoor", "+919000000152"],
    ["channel", "screening", null],
    cv("samir-kapoor-cv.pdf", 212400, "a02"),
  ),
  app(
    A.rvHannah,
    [RV, J.rvTeacher, RV_RETAIN],
    ["Hannah Brooks", "hannah.brooks", "+919000000153"],
    ["referral", "interview", null],
    cv("hannah-brooks-cv.pdf", 256000, "a03"),
  ),
  app(
    A.rvDavid,
    [RV, J.rvTeacher, RV_RETAIN],
    ["David Okafor", "david.okafor", null],
    ["channel", "offer", null],
    cv("david-okafor-cv.pdf", 198650, "a04"),
  ),
  app(
    A.nbMaya,
    [NB, J.nbVisiting, NB_RETAIN],
    ["Maya Lin", "maya.lin", "+919000000154"],
    ["direct", "hired", null],
    cv("maya-lin-cv.pdf", 301200, "a05"),
  ),
  app(
    A.nbOwen,
    [NB, J.nbLecturer, NB_RETAIN],
    ["Owen Reed", "owen.reed", "+919000000155"],
    ["import", "rejected", "not_qualified"],
    cv("owen-reed-cv.pdf", 142900, "a06"),
  ),
  app(
    A.nbNadia,
    [NB, J.nbLecturer, NB_RETAIN],
    ["Nadia Hassan", "nadia.hassan", null],
    ["channel", "withdrawn", null],
    null,
  ),
  app(
    A.nbLucas,
    [NB, J.nbLecturer, NB_RETAIN],
    ["Lucas Meyer", "lucas.meyer", "+919000000156"],
    ["referral", "interview", null],
    cv("lucas-meyer-cv.pdf", 274500, "a08"),
  ),
];
