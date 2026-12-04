import { z } from "zod";
import { CapabilityTierSchema } from "./ai";
import { IdSchema, UtcDateTimeSchema } from "./common";

/**
 * M91 media, portfolios and learning evidence (NEX-251, D87 rule 4).
 *
 * Rules the server enforces (G-6, A-3, V-7): `consentState` is computed from every tagged learner's media consent —
 * `cleared` only when at least one learner is tagged and all are `allowed` — and recomputed when a consent changes, so a withdrawal hides the item from
 * families at once; people are tagged by hand, never by face recognition, and untagged faces are the uploader's duty;
 * AI captions and outcome suggestions need the tenant AI switch and never identify people; exports drop or blur media
 * that shows other tagged learners; files are fetched through a signed endpoint — no key or URL in any contract.
 */

const isUnique = (values: readonly unknown[]) => new Set(values).size === values.length;
const uniqueIds = (max: number) =>
  z.array(IdSchema).max(max).refine(isUnique, { message: "ids must be unique" });
const isNotBefore = (later: string, earlier: string) => Date.parse(later) >= Date.parse(earlier);

const noNullChar = (value: string) => !value.includes("\0");
const cleanUniqueIds = (max: number) =>
  uniqueIds(max).refine((ids) => ids.every(noNullChar), { message: "ids must be valid" });

/** Same rule as a learner document's file name: no path separators, no `.` / `..`, no control characters. */
const PlainFileNameSchema = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (name) => {
      const trimmed = name.trim();
      return (
        trimmed.length > 0 &&
        trimmed !== "." &&
        trimmed !== ".." &&
        !/[/:\\]/.test(name) &&
        [...name].every((character) => {
          const code = character.charCodeAt(0);
          return code >= 32 && (code < 0x7f || code >= 0xa0);
        })
      );
    },
    { message: "fileName must be a plain file name" },
  );

export const MediaConsentStatusSchema = z.enum(["allowed", "opted_out", "pending"]);
export type MediaConsentStatus = z.infer<typeof MediaConsentStatusSchema>;

export const MediaConsentAnswerSchema = z.strictObject({
  status: MediaConsentStatusSchema.exclude(["pending"]),
});
export type MediaConsentAnswer = z.infer<typeof MediaConsentAnswerSchema>;

export const LearnerMediaConsentSchema = z
  .strictObject({
    tenantId: IdSchema,
    learnerId: IdSchema,
    status: MediaConsentStatusSchema,
    /** Consent with purpose `media_sharing`; set unless pending. */
    consentId: IdSchema.nullable(),
    updatedAt: UtcDateTimeSchema,
  })
  .refine((consent) => (consent.status !== "pending") === (consent.consentId !== null), {
    message: "consentId is set exactly when the guardian has answered",
    path: ["consentId"],
  });
export type LearnerMediaConsent = z.infer<typeof LearnerMediaConsentSchema>;

export const MediaVisibilitySchema = z.enum(["staff_only", "tagged_families", "class_families"]);
export type MediaVisibility = z.infer<typeof MediaVisibilitySchema>;

export const MediaConsentStateSchema = z.enum(["cleared", "blocked", "pending"]);
export type MediaConsentState = z.infer<typeof MediaConsentStateSchema>;

export const MediaKindSchema = z.enum(["photo", "video", "audio", "document"]);
export type MediaKind = z.infer<typeof MediaKindSchema>;

/** Maximum size for a single M91 media upload (200 MB, NEX-327). */
export const MEDIA_UPLOAD_MAX_BYTES = 200_000_000;

/** Allowed MIME types per media kind (NEX-327). */
export const MEDIA_UPLOAD_TYPES: Readonly<Record<MediaKind, readonly string[]>> = {
  photo: ["image/jpeg", "image/png", "image/webp"],
  video: ["video/mp4", "video/webm"],
  audio: ["audio/mpeg", "audio/mp4", "audio/webm"],
  document: ["application/pdf"],
};

export const MediaItemSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    institutionId: IdSchema,
    kind: MediaKindSchema,
    fileName: PlainFileNameSchema,
    contentType: z.string().trim().min(1).max(100),
    sizeBytes: z.int().min(1).max(2_000_000_000),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    capturedAt: UtcDateTimeSchema,
    uploadedByProfileId: IdSchema,
    /** Tagged by a person. */
    taggedLearnerIds: uniqueIds(30),
    visibility: MediaVisibilitySchema,
    consentState: MediaConsentStateSchema,
    caption: z.string().trim().max(500).nullable(),
    /** Labelled as AI. */
    aiCaption: z
      .strictObject({ text: z.string().trim().min(1).max(500), tier: CapabilityTierSchema })
      .nullable(),
    outcomeIds: uniqueIds(10),
    aiSuggestedOutcomeIds: uniqueIds(10),
    status: z.enum(["active", "archived", "deleted"]),
    createdAt: UtcDateTimeSchema,
  })
  .refine((item) => item.visibility === "staff_only" || item.consentState === "cleared", {
    message: "only cleared media is shared beyond staff",
    path: ["visibility"],
  })
  .refine((item) => item.visibility === "staff_only" || item.taggedLearnerIds.length > 0, {
    message: "media without tagged learners stays with staff — nobody's consent covers it",
    path: ["taggedLearnerIds"],
  });
export type MediaItem = z.infer<typeof MediaItemSchema>;

/** Step-1 upload request (NEX-327, D126): client sends stripped photo size and SHA-256; never a storage key. */
export const MediaUploadRequestSchema = z
  .strictObject({
    kind: MediaKindSchema,
    fileName: PlainFileNameSchema,
    contentType: z.string().trim().min(1).max(100),
    sizeBytes: z.int().min(1).max(MEDIA_UPLOAD_MAX_BYTES),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    capturedAt: UtcDateTimeSchema,
    taggedLearnerIds: cleanUniqueIds(30),
    visibility: MediaVisibilitySchema,
    caption: z
      .string()
      .trim()
      .max(500)
      .refine(noNullChar, { message: "caption contains control characters" })
      .nullable(),
    outcomeIds: cleanUniqueIds(10),
  })
  .refine((item) => MEDIA_UPLOAD_TYPES[item.kind].includes(item.contentType), {
    message: "contentType is not allowed for this media kind",
    path: ["contentType"],
  })
  .refine((item) => item.visibility === "staff_only" || item.taggedLearnerIds.length > 0, {
    message: "media without tagged learners stays with staff — nobody's consent covers it",
    path: ["taggedLearnerIds"],
  });
export type MediaUploadRequest = z.infer<typeof MediaUploadRequestSchema>;

const SignedUrlSchema = z.url({ protocol: /^https?$/ });

/** Presigned multipart POST form returned by step 1 of an upload (D126); never cached or logged. */
export const SignedUploadFormSchema = z.strictObject({
  url: SignedUrlSchema,
  fields: z.record(z.string(), z.string()),
  expiresAt: UtcDateTimeSchema,
});
export type SignedUploadForm = z.infer<typeof SignedUploadFormSchema>;

export const MediaUploadSchema = z.strictObject({
  mediaItemId: IdSchema,
  upload: SignedUploadFormSchema,
});
export type MediaUpload = z.infer<typeof MediaUploadSchema>;

/** Short-lived signed download link (D126); never cached, stored or logged. */
export const FileLinkSchema = z.strictObject({
  url: SignedUrlSchema,
  expiresAt: UtcDateTimeSchema,
});
export type FileLink = z.infer<typeof FileLinkSchema>;

export const PortfolioSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    learnerId: IdSchema,
    title: z.string().trim().min(1).max(200),
    visibility: z.enum(["learner_and_family", "staff_only"]),
    status: z.enum(["open", "archived"]),
    createdAt: UtcDateTimeSchema,
    updatedAt: UtcDateTimeSchema,
  })
  .refine((portfolio) => isNotBefore(portfolio.updatedAt, portfolio.createdAt), {
    message: "updatedAt is before createdAt",
    path: ["updatedAt"],
  });
export type Portfolio = z.infer<typeof PortfolioSchema>;

export const PortfolioEntryKindSchema = z.enum([
  "media",
  "observation",
  "assignment_submission",
  "credential",
  "reflection",
]);
export type PortfolioEntryKind = z.infer<typeof PortfolioEntryKindSchema>;

export const PortfolioEntrySchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    portfolioId: IdSchema,
    kind: PortfolioEntryKindSchema,
    /** The evidence record; null exactly for a reflection. */
    refId: IdSchema.nullable(),
    /** Set exactly for a reflection; personal data (V-7). */
    reflection: z.string().trim().min(1).max(4000).nullable(),
    outcomeIds: uniqueIds(10),
    addedByProfileId: IdSchema,
    addedByRole: z.enum(["learner", "guardian", "staff"]),
    addedAt: UtcDateTimeSchema,
  })
  .refine((entry) => (entry.kind === "reflection") === (entry.refId === null), {
    message: "refId is null exactly for a reflection",
    path: ["refId"],
  })
  .refine((entry) => (entry.kind === "reflection") === (entry.reflection !== null), {
    message: "reflection text is set exactly for a reflection",
    path: ["reflection"],
  });
export type PortfolioEntry = z.infer<typeof PortfolioEntrySchema>;

export const PortfolioExportStatusSchema = z.enum(["queued", "ready", "failed", "expired"]);
export type PortfolioExportStatus = z.infer<typeof PortfolioExportStatusSchema>;

/** Request body for `POST /portfolios/:id/exports` (NEX-330, D129); never carries a storage key. */
export const PortfolioExportRequestSchema = z.strictObject({
  format: z.enum(["zip", "pdf"]),
});
export type PortfolioExportRequest = z.infer<typeof PortfolioExportRequestSchema>;

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/** A portable export of one learner's portfolio; downloaded through a signed endpoint, never by URL in the contract. */
export const PortfolioExportSchema = z
  .strictObject({
    id: IdSchema,
    tenantId: IdSchema,
    portfolioId: IdSchema,
    format: z.enum(["pdf", "zip"]),
    status: PortfolioExportStatusSchema,
    requestedByProfileId: IdSchema,
    requestedAt: UtcDateTimeSchema,
    readyAt: UtcDateTimeSchema.nullable(),
    expiresAt: UtcDateTimeSchema.nullable(),
    otherLearnersExcluded: z.literal(true),
  })
  .refine(
    (file) =>
      (file.status === "ready" || file.status === "expired") === (file.readyAt !== null) &&
      (file.status === "ready" || file.status === "expired") === (file.expiresAt !== null),
    {
      message: "readyAt and expiresAt are set exactly when the export was produced",
      path: ["readyAt"],
    },
  )
  .refine((file) => file.readyAt === null || isNotBefore(file.readyAt, file.requestedAt), {
    message: "readyAt is before requestedAt",
    path: ["readyAt"],
  })
  .refine(
    (file) =>
      file.readyAt === null ||
      file.expiresAt === null ||
      (Date.parse(file.expiresAt) > Date.parse(file.readyAt) &&
        Date.parse(file.expiresAt) - Date.parse(file.readyAt) <= SEVEN_DAYS_MS),
    { message: "an export expires after it is ready and within 7 days", path: ["expiresAt"] },
  );
export type PortfolioExport = z.infer<typeof PortfolioExportSchema>;
