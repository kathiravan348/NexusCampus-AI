import { describe, expect, it } from "vitest";
import {
  FileLinkSchema,
  LearnerMediaConsentSchema,
  MEDIA_UPLOAD_MAX_BYTES,
  MEDIA_UPLOAD_TYPES,
  MediaConsentAnswerSchema,
  MediaItemSchema,
  MediaUploadRequestSchema,
  MediaUploadSchema,
  PortfolioEntrySchema,
  PortfolioExportRequestSchema,
  PortfolioExportSchema,
  PortfolioSchema,
  type FileLink,
  type MediaConsentAnswer,
  type MediaConsentStatus,
  type MediaItem,
  type MediaKind,
  type MediaUpload,
  type MediaUploadRequest,
  type Portfolio,
  type PortfolioEntry,
  type PortfolioEntryKind,
  type PortfolioExport,
  type PortfolioExportRequest,
} from "./index";

const photo: MediaItem = {
  id: "media-tower",
  tenantId: "tenant-playschool",
  institutionId: "institution-playschool",
  kind: "photo",
  fileName: "tower.jpg",
  contentType: "image/jpeg",
  sizeBytes: 2_400_000,
  sha256: "b".repeat(64),
  capturedAt: "2026-07-06T05:01:00Z",
  uploadedByProfileId: "staff-carer-anu",
  taggedLearnerIds: ["learner-kavin", "learner-meena"],
  visibility: "class_families",
  consentState: "cleared",
  caption: "Tower of six blocks.",
  aiCaption: null,
  outcomeIds: ["milestone-counting-5"],
  aiSuggestedOutcomeIds: [],
  status: "active",
  createdAt: "2026-07-06T05:02:00Z",
};
const portfolio: Portfolio = {
  id: "portfolio-kavin",
  tenantId: "tenant-playschool",
  learnerId: "learner-kavin",
  title: "Kavin — Sunflower room 2026",
  visibility: "learner_and_family",
  status: "open",
  createdAt: "2026-06-01T08:00:00Z",
  updatedAt: "2026-07-06T08:00:00Z",
};
const entry: PortfolioEntry = {
  id: "entry-1",
  tenantId: "tenant-playschool",
  portfolioId: portfolio.id,
  kind: "media",
  refId: photo.id,
  reflection: null,
  outcomeIds: ["milestone-counting-5"],
  addedByProfileId: "staff-carer-anu",
  addedByRole: "staff",
  addedAt: "2026-07-06T08:00:00Z",
};
const exportReady: PortfolioExport = {
  id: "export-1",
  tenantId: "tenant-playschool",
  portfolioId: portfolio.id,
  format: "pdf",
  status: "ready",
  requestedByProfileId: "guardian-kavin-mother",
  requestedAt: "2026-07-31T10:00:00Z",
  readyAt: "2026-07-31T10:02:00Z",
  expiresAt: "2026-08-07T10:02:00Z",
  otherLearnersExcluded: true,
};

describe("media consent and items", () => {
  it("accepts each consent status", () => {
    const base = {
      tenantId: "tenant-playschool",
      learnerId: "learner-kavin",
      updatedAt: "2026-06-01T08:00:00Z",
    };
    const statuses: MediaConsentStatus[] = ["allowed", "opted_out"];
    for (const status of statuses) {
      expect(
        LearnerMediaConsentSchema.safeParse({ ...base, status, consentId: "consent-1" }).success,
      ).toBe(true);
    }
    expect(
      LearnerMediaConsentSchema.safeParse({ ...base, status: "pending", consentId: null }).success,
    ).toBe(true);
    expect(
      LearnerMediaConsentSchema.safeParse({ ...base, status: "allowed", consentId: null }).success,
    ).toBe(false);
  });

  it("accepts guardian media consent answers and rejects pending or extra fields", () => {
    const valid = (raw: unknown) => MediaConsentAnswerSchema.safeParse(raw).success;
    const answers: MediaConsentAnswer[] = [{ status: "allowed" }, { status: "opted_out" }];
    for (const answer of answers) {
      expect(valid(answer)).toBe(true);
    }
    expect(valid({ status: "pending" })).toBe(false);
    expect(valid({ status: "allowed", learnerId: "learner-kavin" })).toBe(false);
    expect(valid({ status: "allowed", consentId: "consent-1" })).toBe(false);
    expect(valid({ status: "allowed", tenantId: "tenant-playschool" })).toBe(false);
  });

  it("accepts a cleared class photo, a blocked staff-only photo and a video with an AI caption", () => {
    expect(MediaItemSchema.safeParse(photo).success).toBe(true);
    const blocked = { ...photo, visibility: "staff_only", consentState: "blocked" };
    expect(MediaItemSchema.safeParse(blocked).success).toBe(true);
    const video = {
      ...photo,
      id: "media-song",
      kind: "video",
      fileName: "song.mp4",
      contentType: "video/mp4",
      aiCaption: { text: "Children singing a counting song.", tier: "fast" },
      aiSuggestedOutcomeIds: ["milestone-counting-10"],
    };
    expect(MediaItemSchema.safeParse(video).success).toBe(true);
  });

  it("refuses sharing without cleared consent and face identifiers", () => {
    expect(MediaItemSchema.safeParse({ ...photo, consentState: "blocked" }).success).toBe(false);
    expect(
      MediaItemSchema.safeParse({
        ...photo,
        visibility: "tagged_families",
        consentState: "pending",
      }).success,
    ).toBe(false);
    expect(MediaItemSchema.safeParse({ ...photo, faceIds: ["f1"] }).success).toBe(false);
    expect(MediaItemSchema.safeParse({ ...photo, taggedLearnerIds: [] }).success).toBe(false);
    expect(
      MediaItemSchema.safeParse({ ...photo, taggedLearnerIds: [], visibility: "staff_only" })
        .success,
    ).toBe(true);
    const thirtyOne = Array.from({ length: 31 }, (_, index) => `learner-${index}`);
    expect(MediaItemSchema.safeParse({ ...photo, taggedLearnerIds: thirtyOne }).success).toBe(
      false,
    );
    expect(MediaItemSchema.safeParse({ ...photo, sha256: "B".repeat(64) }).success).toBe(false);
    expect(MediaItemSchema.safeParse({ ...photo, url: "https://x/tower.jpg" }).success).toBe(false);
  });
});

describe("portfolios and entries", () => {
  it("accepts an open and an archived portfolio and each entry kind", () => {
    expect(PortfolioSchema.safeParse(portfolio).success).toBe(true);
    expect(
      PortfolioSchema.safeParse({ ...portfolio, status: "archived", visibility: "staff_only" })
        .success,
    ).toBe(true);
    const kinds: PortfolioEntryKind[] = [
      "media",
      "observation",
      "assignment_submission",
      "credential",
    ];
    for (const kind of kinds) {
      expect(PortfolioEntrySchema.safeParse({ ...entry, kind }).success).toBe(true);
    }
    const reflection = {
      ...entry,
      kind: "reflection",
      refId: null,
      reflection: "I liked counting the blocks.",
      addedByRole: "learner",
    };
    expect(PortfolioEntrySchema.safeParse(reflection).success).toBe(true);
  });

  it("rejects mismatched references and reflections", () => {
    const reflection = { ...entry, kind: "reflection", refId: null, reflection: "Text." };
    expect(PortfolioEntrySchema.safeParse({ ...reflection, refId: "media-1" }).success).toBe(false);
    expect(PortfolioEntrySchema.safeParse({ ...reflection, reflection: null }).success).toBe(false);
    expect(PortfolioEntrySchema.safeParse({ ...entry, refId: null }).success).toBe(false);
    expect(PortfolioEntrySchema.safeParse({ ...entry, reflection: "Text." }).success).toBe(false);
  });
});

describe("portfolio exports", () => {
  it("accepts each status", () => {
    const pending = { readyAt: null, expiresAt: null };
    expect(
      PortfolioExportSchema.safeParse({ ...exportReady, ...pending, status: "queued" }).success,
    ).toBe(true);
    expect(
      PortfolioExportSchema.safeParse({ ...exportReady, ...pending, status: "failed" }).success,
    ).toBe(true);
    expect(PortfolioExportSchema.safeParse(exportReady).success).toBe(true);
    expect(PortfolioExportSchema.safeParse({ ...exportReady, status: "expired" }).success).toBe(
      true,
    );
  });

  it("rejects missing or long expiry and included learners", () => {
    expect(PortfolioExportSchema.safeParse({ ...exportReady, expiresAt: null }).success).toBe(
      false,
    );
    expect(
      PortfolioExportSchema.safeParse({ ...exportReady, expiresAt: "2026-08-08T10:02:01Z" })
        .success,
    ).toBe(false);
    expect(
      PortfolioExportSchema.safeParse({ ...exportReady, expiresAt: exportReady.readyAt }).success,
    ).toBe(false);
    expect(
      PortfolioExportSchema.safeParse({ ...exportReady, otherLearnersExcluded: false }).success,
    ).toBe(false);
    expect(
      PortfolioExportSchema.safeParse({ ...exportReady, downloadUrl: "https://x/e.pdf" }).success,
    ).toBe(false);
  });

  it("validates export requests and rejects unknown formats or extra fields", () => {
    const requests: PortfolioExportRequest[] = [{ format: "zip" }, { format: "pdf" }];
    for (const req of requests) {
      expect(PortfolioExportRequestSchema.safeParse(req).success).toBe(true);
    }
    expect(PortfolioExportRequestSchema.safeParse({}).success).toBe(false);
    expect(PortfolioExportRequestSchema.safeParse({ format: "tar" }).success).toBe(false);
    expect(
      PortfolioExportRequestSchema.safeParse({ format: "zip", storageKey: "t/1/m91/obj" }).success,
    ).toBe(false);
    expect(
      PortfolioExportRequestSchema.safeParse({ format: "pdf", portfolioId: portfolio.id }).success,
    ).toBe(false);
  });
});

describe("media upload and file link contracts", () => {
  const uploadReq: MediaUploadRequest = {
    kind: "photo",
    fileName: "tower.jpg",
    contentType: "image/jpeg",
    sizeBytes: 120_000,
    sha256: "a".repeat(64),
    capturedAt: "2026-07-06T05:01:00Z",
    taggedLearnerIds: ["learner-kavin"],
    visibility: "tagged_families",
    caption: "Tower of blocks.",
    outcomeIds: ["milestone-counting-5"],
  };

  it("accepts every allowed kind and contentType pair", () => {
    const kinds = Object.keys(MEDIA_UPLOAD_TYPES) as MediaKind[];
    for (const kind of kinds) {
      for (const contentType of MEDIA_UPLOAD_TYPES[kind]) {
        expect(
          MediaUploadRequestSchema.safeParse({ ...uploadReq, kind, contentType }).success,
        ).toBe(true);
      }
    }
    expect(
      MediaUploadRequestSchema.safeParse({
        ...uploadReq,
        sizeBytes: MEDIA_UPLOAD_MAX_BYTES,
        visibility: "staff_only",
        taggedLearnerIds: [],
        caption: null,
        outcomeIds: [],
      }).success,
    ).toBe(true);
  });

  it("rejects disallowed types, oversized files, unshared rules, bad names and storage keys", () => {
    expect(
      MediaUploadRequestSchema.safeParse({ ...uploadReq, kind: "photo", contentType: "image/gif" })
        .success,
    ).toBe(false);
    expect(
      MediaUploadRequestSchema.safeParse({ ...uploadReq, kind: "photo", contentType: "video/mp4" })
        .success,
    ).toBe(false);
    expect(
      MediaUploadRequestSchema.safeParse({
        ...uploadReq,
        kind: "document",
        contentType: "text/plain",
      }).success,
    ).toBe(false);
    expect(MediaUploadRequestSchema.safeParse({ ...uploadReq, sizeBytes: 0 }).success).toBe(false);
    expect(
      MediaUploadRequestSchema.safeParse({ ...uploadReq, sizeBytes: MEDIA_UPLOAD_MAX_BYTES + 1 })
        .success,
    ).toBe(false);
    expect(MediaUploadRequestSchema.safeParse({ ...uploadReq, taggedLearnerIds: [] }).success).toBe(
      false,
    );
    expect(MediaUploadRequestSchema.safeParse({ ...uploadReq, fileName: "../a.jpg" }).success).toBe(
      false,
    );
    expect(
      MediaUploadRequestSchema.safeParse({ ...uploadReq, storageKey: "t/1/m91/obj" }).success,
    ).toBe(false);
  });

  it("validates signed upload forms and file links and rejects extra fields or unsafe urls", () => {
    const upload: MediaUpload = {
      mediaItemId: "med-1",
      upload: {
        url: "https://storage.invalid/uploads/tok-1",
        fields: { key: "t/1/m91/obj", "Content-Type": "image/jpeg" },
        expiresAt: "2026-07-06T05:16:00Z",
      },
    };
    expect(MediaUploadSchema.safeParse(upload).success).toBe(true);
    expect(MediaUploadSchema.safeParse({ ...upload, storageKey: "t/1/m91/obj" }).success).toBe(
      false,
    );
    expect(
      MediaUploadSchema.safeParse({
        ...upload,
        upload: { ...upload.upload, url: "javascript:alert(1)" },
      }).success,
    ).toBe(false);

    const link: FileLink = {
      url: "https://storage.invalid/files/tok-2",
      expiresAt: "2026-07-06T05:06:00Z",
    };
    expect(FileLinkSchema.safeParse(link).success).toBe(true);
    expect(FileLinkSchema.safeParse({ ...link, storageKey: "t/1/m91/obj" }).success).toBe(false);
    expect(FileLinkSchema.safeParse({ ...link, url: "data:text/plain;base64,QQ==" }).success).toBe(
      false,
    );
  });
});
