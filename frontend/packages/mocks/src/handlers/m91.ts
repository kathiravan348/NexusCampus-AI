import {
  ConsentSchema,
  FileLinkSchema,
  LearnerMediaConsentSchema,
  MediaConsentAnswerSchema,
  MediaItemSchema,
  MediaUploadRequestSchema,
  MediaUploadSchema,
  PortfolioEntrySchema,
  PortfolioExportRequestSchema,
  PortfolioExportSchema,
  PortfolioSchema,
  pageSchema,
  type LearnerMediaConsent,
  type MediaConsentState,
  type MediaItem,
  type MediaUpload,
  type MediaUploadRequest,
  type PortfolioExport,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  type Viewer,
  tenantDate,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { ownLearnerIds } from "./m37";
import { API_BASE, found, get, list, ok, param } from "./route";

const MEDIA = { module: "M91", permission: "m91.media.read" } as const;
const MANAGE = "m91.media.manage";
const PORTFOLIO = { module: "M91", permission: "m91.portfolio.read" } as const;
const INVALID_FIELD = "Invalid media consent field";
const INVALID_UPLOAD_FIELD = "Invalid media upload field";
const INVALID_EXPORT_FIELD = "Invalid portfolio export field";
const STORAGE_ORIGIN = "https://storage.invalid";
const UPLOAD_TTL_MS = 15 * 60 * 1000;
const FETCH_TTL_MS = 5 * 60 * 1000;
const EXPORT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_EXPORT_MEDIA_ENTRIES = 200;
const MAX_EXPORT_MEDIA_BYTES = 500_000_000;
const EXPORT_PROFILE_KINDS = new Set(["staff", "guardian", "learner"]);

interface StoredObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

interface PendingMediaItem {
  readonly id: string;
  readonly tenantId: string;
  readonly institutionId: string;
  readonly uploadedByProfileId: string;
  readonly input: MediaUploadRequest;
  readonly createdAt: string;
  readonly uploadKey: string;
}

interface MediaFileState {
  readonly pending: Map<string, PendingMediaItem>;
  readonly objects: Map<string, StoredObject>;
  readonly itemKeys: Map<string, string>;
  readonly exportKeys: Map<string, string>;
  readonly uploadReplays: Map<string, { bodyHash: string; response: MediaUpload }>;
  readonly exportReplays: Map<string, { requestHash: string; response: PortfolioExport }>;
  readonly uploadForms: Map<string, { key: string; expiresAt: string }>;
  readonly fetchLinks: Map<
    string,
    { key: string; contentType: string; fileName: string; expiresAt: string }
  >;
}

type AnswerReplayMap = Map<string, LearnerMediaConsent>;
const answerReplays = new WeakMap<readonly LearnerMediaConsent[], AnswerReplayMap>();
const mediaFileStates = new WeakMap<readonly MediaItem[], MediaFileState>();

function invalidFields(paths: string[], message: string = INVALID_FIELD): Response {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message })),
  );
}

function fileState(): MediaFileState {
  let state = mediaFileStates.get(mockDb.mediaItems);
  if (!state) {
    state = {
      pending: new Map(),
      objects: new Map(),
      itemKeys: new Map(),
      exportKeys: new Map(),
      uploadReplays: new Map(),
      exportReplays: new Map(),
      uploadForms: new Map(),
      fetchLinks: new Map(),
    };
    mediaFileStates.set(mockDb.mediaItems, state);
  }
  return state;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function staffProfiles(viewer: Viewer): Map<string, string> {
  const rows = ofTenant(mockDb.roleProfiles, viewer.tenantId)
    .filter((row) => row.personId === viewer.personId && row.kind === "staff")
    .sort((a, b) => a.id.localeCompare(b.id));
  const out = new Map<string, string>();
  for (const row of rows) {
    if (!out.has(row.institutionId)) out.set(row.institutionId, row.id);
  }
  if (out.size === 0) throw new ApiFailure("not_found");
  return out;
}

function computeConsentState(
  tenantId: string,
  taggedLearnerIds: readonly string[],
): MediaConsentState {
  if (taggedLearnerIds.length === 0) return "pending";
  const mediaConsents = new Map(
    ofTenant(mockDb.learnerMediaConsents, tenantId).map((row) => [row.learnerId, row]),
  );
  const consents = new Map(ofTenant(mockDb.consents, tenantId).map((row) => [row.id, row]));
  let allCleared = true;
  for (const learnerId of taggedLearnerIds) {
    const lc = mediaConsents.get(learnerId);
    if (!lc) {
      allCleared = false;
      continue;
    }
    const src = lc.consentId !== null ? consents.get(lc.consentId) : undefined;
    if (lc.status === "opted_out" || (src && src.status === "withdrawn")) return "blocked";
    if (lc.status !== "allowed" || !src || src.status !== "granted") allCleared = false;
  }
  return allCleared ? "cleared" : "pending";
}

function projectMediaItem(tenantId: string, item: MediaItem): MediaItem {
  const consentState = computeConsentState(tenantId, item.taggedLearnerIds);
  return MediaItemSchema.parse({
    ...item,
    consentState,
    visibility: consentState === "cleared" ? item.visibility : "staff_only",
  });
}

function replayStore(): AnswerReplayMap {
  let store = answerReplays.get(mockDb.learnerMediaConsents);
  if (!store) {
    store = new Map();
    answerReplays.set(mockDb.learnerMediaConsents, store);
  }
  return store;
}

function findMediaConsentIndex(
  tenantId: string,
  personId: string,
  consentId: string | null,
): number {
  if (consentId !== null) {
    const byId = mockDb.consents.findIndex(
      (row) => row.tenantId === tenantId && row.id === consentId,
    );
    if (byId >= 0) return byId;
  }
  return mockDb.consents.findIndex(
    (row) =>
      row.tenantId === tenantId && row.personId === personId && row.purpose === "media_sharing",
  );
}

/** Learners the viewer is a guardian of with parental responsibility in effect today (NEX-276, D93). */
function responsibleLearnerIds(viewer: Viewer): Set<string> {
  const today = tenantDate(viewer.tenantId);
  const personIds = new Set(
    ofTenant(mockDb.guardianRelationships, viewer.tenantId)
      .filter(
        (row) =>
          row.guardianPersonId === viewer.personId &&
          row.parentalResponsibility &&
          row.effectiveFrom <= today &&
          (row.effectiveTo === null || row.effectiveTo >= today),
      )
      .map((row) => row.learnerPersonId),
  );
  return new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => personIds.has(row.personId))
      .map((row) => row.id),
  );
}

async function answerMediaConsent(request: Request, learnerId: string): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, PORTFOLIO.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(PORTFOLIO.permission)) throw new ApiFailure("forbidden");

    const learner = found(
      ofTenant(mockDb.learners, viewer.tenantId).find((row) => row.id === learnerId),
    );
    if (!responsibleLearnerIds(viewer).has(learner.id)) throw new ApiFailure("not_found");

    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key) {
      throw new ApiFailure("invalid_request", [
        { path: "Idempotency-Key", message: "Idempotency-Key is required" },
      ]);
    }

    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, learner.id, key]);
    const replays = replayStore();
    const raw: unknown = await request.json().catch(() => undefined);
    const saved = replays.get(replayKey);
    if (saved) return HttpResponse.json(saved, { status: 200 });

    const parsed = MediaConsentAnswerSchema.safeParse(raw);
    if (!parsed.success) {
      return invalidFields(parsed.error.issues.map((issue) => issue.path.join(".")));
    }

    const now = new Date().toISOString();
    const { status } = parsed.data;
    const existingMediaIndex = mockDb.learnerMediaConsents.findIndex(
      (row) => row.tenantId === viewer.tenantId && row.learnerId === learner.id,
    );
    const existingMedia =
      existingMediaIndex >= 0 ? mockDb.learnerMediaConsents[existingMediaIndex] : undefined;
    const existingConsentIndex = findMediaConsentIndex(
      viewer.tenantId,
      learner.personId,
      existingMedia?.consentId ?? null,
    );
    const existingConsent =
      existingConsentIndex >= 0 ? mockDb.consents[existingConsentIndex] : undefined;

    const recordedAt =
      status === "allowed" ||
      !existingConsent ||
      Date.parse(existingConsent.recordedAt) > Date.parse(now)
        ? now
        : existingConsent.recordedAt;
    const nextConsent = ConsentSchema.parse({
      id: existingConsent?.id ?? `consent-${globalThis.crypto.randomUUID()}`,
      tenantId: viewer.tenantId,
      personId: learner.personId,
      purpose: "media_sharing",
      status: status === "allowed" ? "granted" : "withdrawn",
      givenByPersonId: viewer.personId,
      method: "in_app",
      recordedAt,
      withdrawnAt: status === "allowed" ? null : now,
    });
    const nextMediaConsent = LearnerMediaConsentSchema.parse({
      tenantId: viewer.tenantId,
      learnerId: learner.id,
      status,
      consentId: nextConsent.id,
      updatedAt: now,
    });

    if (existingConsentIndex >= 0) {
      mockDb.consents[existingConsentIndex] = nextConsent;
    } else {
      mockDb.consents.push(nextConsent);
    }
    if (existingMediaIndex >= 0) {
      mockDb.learnerMediaConsents[existingMediaIndex] = nextMediaConsent;
    } else {
      mockDb.learnerMediaConsents.push(nextMediaConsent);
    }
    replays.set(replayKey, nextMediaConsent);
    return HttpResponse.json(nextMediaConsent, { status: 200 });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function isMediaClearedForFamily(tenantId: string, mediaItemId: string): boolean {
  const item = ofTenant(mockDb.mediaItems, tenantId).find((row) => row.id === mediaItemId);
  if (!item || item.status === "deleted" || item.consentState !== "cleared") return false;
  return computeConsentState(tenantId, item.taggedLearnerIds) === "cleared";
}

async function initiateMediaUpload(request: Request): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, MEDIA.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(MANAGE)) throw new ApiFailure("forbidden");

    const profiles = staffProfiles(viewer);
    const [institutionId, profileId] = profiles.entries().next().value as [string, string];

    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128) {
      throw new ApiFailure("invalid_request", [
        { path: "Idempotency-Key", message: "Idempotency-Key is required" },
      ]);
    }

    const rawText = await request.text();
    const bodyHash = await sha256Hex(new TextEncoder().encode(rawText));
    const state = fileState();
    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, key]);
    const saved = state.uploadReplays.get(replayKey);
    if (saved) {
      if (saved.bodyHash !== bodyHash) throw new ApiFailure("conflict");
      return HttpResponse.json(saved.response, { status: 201 });
    }

    let raw: unknown;
    try {
      raw = rawText === "" ? null : (JSON.parse(rawText) as unknown);
    } catch {
      return invalidFields(["body"], INVALID_UPLOAD_FIELD);
    }

    const parsed = MediaUploadRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const paths = parsed.error.issues.map((issue) =>
        issue.code === "unrecognized_keys" || issue.path.length === 0
          ? "body"
          : issue.path.join("."),
      );
      return invalidFields(paths, INVALID_UPLOAD_FIELD);
    }

    const data = parsed.data;
    if (data.taggedLearnerIds.length > 0) {
      const known = new Set(
        ofTenant(mockDb.learners, viewer.tenantId)
          .filter((row) => row.institutionId === institutionId)
          .map((row) => row.id),
      );
      if (data.taggedLearnerIds.some((id) => !known.has(id))) {
        return invalidFields(["taggedLearnerIds"], INVALID_UPLOAD_FIELD);
      }
    }

    const mediaItemId = `med-${globalThis.crypto.randomUUID()}`;
    const uploadKey = `t/${viewer.tenantId}/m91/obj_${globalThis.crypto.randomUUID()}`;
    const formToken = globalThis.crypto.randomUUID();
    const expiresAt = new Date(Date.now() + UPLOAD_TTL_MS).toISOString();

    state.pending.set(mediaItemId, {
      id: mediaItemId,
      tenantId: viewer.tenantId,
      institutionId,
      uploadedByProfileId: profileId,
      input: data,
      createdAt: new Date().toISOString(),
      uploadKey,
    });
    state.uploadForms.set(formToken, { key: uploadKey, expiresAt });

    const response = MediaUploadSchema.parse({
      mediaItemId,
      upload: {
        url: `${STORAGE_ORIGIN}/uploads/${formToken}`,
        fields: {
          key: uploadKey,
          "Content-Type": data.contentType,
          policy: "mock-policy",
          "X-Amz-Signature": "mock-signature",
        },
        expiresAt,
      },
    });
    state.uploadReplays.set(replayKey, { bodyHash, response });
    return HttpResponse.json(response, { status: 201 });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

async function completeMediaUpload(request: Request, itemId: string): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, MEDIA.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(MANAGE)) throw new ApiFailure("forbidden");

    const profiles = staffProfiles(viewer);
    const state = fileState();

    const stored = ofTenant(mockDb.mediaItems, viewer.tenantId).find(
      (row) => row.id === itemId && profiles.has(row.institutionId) && row.status !== "deleted",
    );
    if (stored) {
      if (!state.itemKeys.has(stored.id)) throw new ApiFailure("not_found");
      return HttpResponse.json(projectMediaItem(viewer.tenantId, stored), { status: 200 });
    }

    const pending = state.pending.get(itemId);
    if (!pending || pending.tenantId !== viewer.tenantId || !profiles.has(pending.institutionId)) {
      throw new ApiFailure("not_found");
    }

    const uploaded = state.objects.get(pending.uploadKey);
    state.objects.delete(pending.uploadKey);
    if (
      !uploaded ||
      uploaded.bytes.byteLength !== pending.input.sizeBytes ||
      uploaded.contentType !== pending.input.contentType ||
      (await sha256Hex(uploaded.bytes)) !== pending.input.sha256
    ) {
      return invalidFields(["file"], INVALID_UPLOAD_FIELD);
    }

    // D128: promote verified bytes to a fresh private key so the old upload form can never alter them.
    const finalKey = `t/${viewer.tenantId}/m91/obj_${globalThis.crypto.randomUUID()}`;
    state.objects.set(finalKey, uploaded);
    state.itemKeys.set(pending.id, finalKey);
    state.pending.delete(pending.id);

    const consentState = computeConsentState(viewer.tenantId, pending.input.taggedLearnerIds);
    const item = MediaItemSchema.parse({
      id: pending.id,
      tenantId: pending.tenantId,
      institutionId: pending.institutionId,
      kind: pending.input.kind,
      fileName: pending.input.fileName,
      contentType: pending.input.contentType,
      sizeBytes: pending.input.sizeBytes,
      sha256: pending.input.sha256,
      capturedAt: pending.input.capturedAt,
      uploadedByProfileId: pending.uploadedByProfileId,
      taggedLearnerIds: pending.input.taggedLearnerIds,
      visibility: consentState === "cleared" ? pending.input.visibility : "staff_only",
      consentState,
      caption: pending.input.caption,
      aiCaption: null,
      outcomeIds: pending.input.outcomeIds,
      aiSuggestedOutcomeIds: [],
      status: "active",
      createdAt: pending.createdAt,
    });
    mockDb.mediaItems.push(item);
    return HttpResponse.json(item, { status: 200 });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function canNonStaffFetchMedia(viewer: Viewer, mediaItemId: string): boolean {
  const ownLearners = new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => row.personId === viewer.personId)
      .map((row) => row.id),
  );
  const responsible = responsibleLearnerIds(viewer);
  const visiblePortfolioIds = new Set(
    ofTenant(mockDb.portfolios, viewer.tenantId)
      .filter(
        (row) =>
          row.visibility === "learner_and_family" &&
          (ownLearners.has(row.learnerId) || responsible.has(row.learnerId)),
      )
      .map((row) => row.id),
  );
  return ofTenant(mockDb.portfolioEntries, viewer.tenantId).some(
    (entry) =>
      entry.kind === "media" &&
      entry.refId === mediaItemId &&
      visiblePortfolioIds.has(entry.portfolioId),
  );
}

function portfolioAccess(viewer: Viewer) {
  const isStaff =
    viewer.permissions.has("m91.media.read") || viewer.permissions.has("m91.media.manage");
  const learnerIds = isStaff
    ? new Set(ofTenant(mockDb.learners, viewer.tenantId).map((row) => row.id))
    : ownLearnerIds(viewer);
  const checkLearner = (id: string) => {
    if (!learnerIds.has(id)) throw new ApiFailure("not_found");
  };
  const portfolios = ofTenant(mockDb.portfolios, viewer.tenantId).filter(
    (row) => learnerIds.has(row.learnerId) && (isStaff || row.visibility === "learner_and_family"),
  );
  const portfolioById = (id: string | undefined) => found(portfolios.find((p) => p.id === id));
  return { isStaff, portfolios, checkLearner, portfolioById };
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    c = CRC32_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/** Builds a minimal uncompressed (STORE) PKZIP archive with a single file entry. */
function buildSingleFileZip(fileName: string, content: Uint8Array): Uint8Array {
  const nameBytes = new TextEncoder().encode(fileName);
  const crc = crc32(content);
  const size = content.byteLength;
  const nameLen = nameBytes.byteLength;
  const localLen = 30 + nameLen + size;
  const cdLen = 46 + nameLen;
  const out = new Uint8Array(localLen + cdLen + 22);
  const view = new DataView(out.buffer);

  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true);
  view.setUint32(14, crc, true);
  view.setUint32(18, size, true);
  view.setUint32(22, size, true);
  view.setUint16(26, nameLen, true);
  out.set(nameBytes, 30);
  out.set(content, 30 + nameLen);

  const cdOff = localLen;
  view.setUint32(cdOff, 0x02014b50, true);
  view.setUint16(cdOff + 4, 20, true);
  view.setUint16(cdOff + 6, 20, true);
  view.setUint32(cdOff + 16, crc, true);
  view.setUint32(cdOff + 20, size, true);
  view.setUint32(cdOff + 24, size, true);
  view.setUint16(cdOff + 28, nameLen, true);
  out.set(nameBytes, cdOff + 46);

  const eocdOff = localLen + cdLen;
  view.setUint32(eocdOff, 0x06054b50, true);
  view.setUint16(eocdOff + 8, 1, true);
  view.setUint16(eocdOff + 10, 1, true);
  view.setUint32(eocdOff + 12, cdLen, true);
  view.setUint32(eocdOff + 16, cdOff, true);
  return out;
}

function requesterProfileId(viewer: Viewer, institutionId: string): string {
  const rows = ofTenant(mockDb.roleProfiles, viewer.tenantId)
    .filter(
      (row) =>
        row.personId === viewer.personId &&
        row.institutionId === institutionId &&
        EXPORT_PROFILE_KINDS.has(row.kind),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
  return found(rows[0]).id;
}

async function requestPortfolioExport(request: Request, portfolioId: string): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, PORTFOLIO.module)) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(PORTFOLIO.permission)) throw new ApiFailure("forbidden");

    const { isStaff, portfolioById } = portfolioAccess(viewer);
    const portfolio = portfolioById(portfolioId);
    const learner = found(
      ofTenant(mockDb.learners, viewer.tenantId).find((row) => row.id === portfolio.learnerId),
    );
    const profileId = requesterProfileId(viewer, learner.institutionId);

    const key = request.headers.get("Idempotency-Key")?.trim();
    if (!key || key.length > 128) {
      throw new ApiFailure("invalid_request", [
        { path: "Idempotency-Key", message: "Idempotency-Key is required" },
      ]);
    }

    const rawText = await request.text();
    const requestHash = await sha256Hex(new TextEncoder().encode(`${portfolio.id}\0${rawText}`));
    const state = fileState();
    const replayKey = JSON.stringify([viewer.tenantId, viewer.userId, key]);
    const saved = state.exportReplays.get(replayKey);
    if (saved) {
      if (saved.requestHash !== requestHash) throw new ApiFailure("conflict");
      return HttpResponse.json(saved.response, { status: 201 });
    }

    let raw: unknown;
    try {
      raw = rawText === "" ? null : (JSON.parse(rawText) as unknown);
    } catch {
      return invalidFields(["body"], INVALID_EXPORT_FIELD);
    }

    const parsed = PortfolioExportRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const paths = parsed.error.issues.map((issue) =>
        issue.code === "unrecognized_keys" || issue.path.length === 0
          ? "body"
          : issue.path.join("."),
      );
      return invalidFields(paths, INVALID_EXPORT_FIELD);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const exportId = `pfx-${globalThis.crypto.randomUUID()}`;

    if (parsed.data.format === "pdf") {
      const record = PortfolioExportSchema.parse({
        id: exportId,
        tenantId: viewer.tenantId,
        portfolioId: portfolio.id,
        format: "pdf",
        status: "queued",
        requestedByProfileId: profileId,
        requestedAt: nowIso,
        readyAt: null,
        expiresAt: null,
        otherLearnersExcluded: true,
      });
      mockDb.portfolioExports.push(record);
      state.exportReplays.set(replayKey, { requestHash, response: record });
      return HttpResponse.json(record, { status: 201 });
    }

    const visibleEntries = ofTenant(mockDb.portfolioEntries, viewer.tenantId).filter(
      (row) =>
        row.portfolioId === portfolio.id &&
        (isStaff ||
          row.kind !== "media" ||
          (row.refId !== null && isMediaClearedForFamily(viewer.tenantId, row.refId))),
    );
    const mediaById = new Map(
      ofTenant(mockDb.mediaItems, viewer.tenantId).map((row) => [row.id, row]),
    );
    let mediaCount = 0;
    let mediaBytes = 0;
    const manifestEntries: { id: string; kind: string; addedAt: string }[] = [];
    for (const entry of visibleEntries) {
      if (entry.kind === "media") {
        mediaCount += 1;
        const item = entry.refId !== null ? mediaById.get(entry.refId) : undefined;
        if (
          item &&
          item.status !== "deleted" &&
          item.taggedLearnerIds.length === 1 &&
          item.taggedLearnerIds[0] === portfolio.learnerId
        ) {
          mediaBytes += item.sizeBytes;
        }
      }
      manifestEntries.push({ id: entry.id, kind: entry.kind, addedAt: entry.addedAt });
    }
    if (mediaCount > MAX_EXPORT_MEDIA_ENTRIES || mediaBytes > MAX_EXPORT_MEDIA_BYTES) {
      return invalidFields(["portfolio"], INVALID_EXPORT_FIELD);
    }

    const manifestBytes = new TextEncoder().encode(
      JSON.stringify({
        portfolioId: portfolio.id,
        otherLearnersExcluded: true,
        entries: manifestEntries,
      }),
    );
    const zipBytes = buildSingleFileZip("manifest.json", manifestBytes);
    const exportKey = `t/${viewer.tenantId}/m91/obj_${globalThis.crypto.randomUUID()}`;
    const record = PortfolioExportSchema.parse({
      id: exportId,
      tenantId: viewer.tenantId,
      portfolioId: portfolio.id,
      format: "zip",
      status: "ready",
      requestedByProfileId: profileId,
      requestedAt: nowIso,
      readyAt: nowIso,
      expiresAt: new Date(nowMs + EXPORT_TTL_MS).toISOString(),
      otherLearnersExcluded: true,
    });
    state.objects.set(exportKey, { bytes: zipBytes, contentType: "application/zip" });
    state.exportKeys.set(record.id, exportKey);
    mockDb.portfolioExports.push(record);
    state.exportReplays.set(replayKey, { requestHash, response: record });
    return HttpResponse.json(record, { status: 201 });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

export const m91Handlers = [
  http.post(`*${API_BASE}/media-items/uploads`, ({ request }) => initiateMediaUpload(request)),
  http.post(`*${API_BASE}/media-items/:id/complete`, ({ request, params }) =>
    completeMediaUpload(request, String(params["id"])),
  ),
  get("/media-items/:id/file", { module: MEDIA.module }, (ctx) => {
    const staff = ctx.viewer.permissions.has(MEDIA.permission);
    if (!staff && !ctx.viewer.permissions.has(PORTFOLIO.permission)) {
      throw new ApiFailure("forbidden");
    }
    const item = found(
      ofTenant(mockDb.mediaItems, ctx.viewer.tenantId).find(
        (row) => row.id === ctx.params["id"] && row.status !== "deleted",
      ),
    );
    const state = fileState();
    const finalKey = found(state.itemKeys.get(item.id));
    if (!staff) {
      if (
        computeConsentState(ctx.viewer.tenantId, item.taggedLearnerIds) !== "cleared" ||
        !canNonStaffFetchMedia(ctx.viewer, item.id)
      ) {
        throw new ApiFailure("not_found");
      }
    }
    const fetchToken = globalThis.crypto.randomUUID();
    const expiresAt = new Date(Date.now() + FETCH_TTL_MS).toISOString();
    state.fetchLinks.set(fetchToken, {
      key: finalKey,
      contentType: item.contentType,
      fileName: item.fileName,
      expiresAt,
    });
    return ok(FileLinkSchema, { url: `${STORAGE_ORIGIN}/files/${fetchToken}`, expiresAt });
  }),
  http.put(`*${API_BASE}/learners/:learnerId/media-consent`, ({ request, params }) =>
    answerMediaConsent(request, String(params["learnerId"])),
  ),
  get("/media-items", MEDIA, (ctx) => {
    const rows = ofTenant(mockDb.mediaItems, ctx.viewer.tenantId).filter(
      (row) => row.status !== "deleted",
    );
    return list(ctx, rows, pageSchema(MediaItemSchema));
  }),
  /** Staff with `m91.media.read` read every row; a guardian reads only their responsible children's rows (D93). */
  get("/learner-media-consents", { module: MEDIA.module }, (ctx) => {
    const { permissions } = ctx.viewer;
    const staff = permissions.has(MEDIA.permission);
    if (!staff && !permissions.has(PORTFOLIO.permission)) throw new ApiFailure("forbidden");
    const visibleLearnerIds = staff
      ? new Set(ofTenant(mockDb.learners, ctx.viewer.tenantId).map((row) => row.id))
      : responsibleLearnerIds(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null && !visibleLearnerIds.has(learnerId)) {
      throw new ApiFailure("not_found");
    }
    const rows = ofTenant(mockDb.learnerMediaConsents, ctx.viewer.tenantId).filter(
      (row) =>
        visibleLearnerIds.has(row.learnerId) && (learnerId === null || row.learnerId === learnerId),
    );
    return list(ctx, rows, pageSchema(LearnerMediaConsentSchema));
  }),
  get("/portfolios", PORTFOLIO, (ctx) => {
    const { portfolios, checkLearner } = portfolioAccess(ctx.viewer);
    const learnerId = param(ctx.url, "learnerId");
    if (learnerId !== null) checkLearner(learnerId);
    const rows = portfolios.filter((row) => learnerId === null || row.learnerId === learnerId);
    return list(ctx, rows, pageSchema(PortfolioSchema));
  }),
  get("/portfolios/:id", PORTFOLIO, (ctx) =>
    ok(PortfolioSchema, portfolioAccess(ctx.viewer).portfolioById(ctx.params["id"])),
  ),
  get("/portfolios/:id/entries", PORTFOLIO, (ctx) => {
    const { isStaff, portfolioById } = portfolioAccess(ctx.viewer);
    const portfolio = portfolioById(ctx.params["id"]);
    const rows = ofTenant(mockDb.portfolioEntries, ctx.viewer.tenantId).filter(
      (row) =>
        row.portfolioId === portfolio.id &&
        (isStaff ||
          row.kind !== "media" ||
          (row.refId !== null && isMediaClearedForFamily(ctx.viewer.tenantId, row.refId))),
    );
    return list(ctx, rows, pageSchema(PortfolioEntrySchema));
  }),
  get("/portfolios/:id/exports", PORTFOLIO, (ctx) => {
    const portfolio = portfolioAccess(ctx.viewer).portfolioById(ctx.params["id"]);
    const rows = ofTenant(mockDb.portfolioExports, ctx.viewer.tenantId).filter(
      (row) => row.portfolioId === portfolio.id,
    );
    return list(ctx, rows, pageSchema(PortfolioExportSchema));
  }),
  http.post(`*${API_BASE}/portfolios/:id/exports`, ({ request, params }) =>
    requestPortfolioExport(request, String(params["id"])),
  ),
  get("/portfolio-exports/:id/file", PORTFOLIO, (ctx) => {
    const exportRow = found(
      ofTenant(mockDb.portfolioExports, ctx.viewer.tenantId).find(
        (row) => row.id === ctx.params["id"],
      ),
    );
    portfolioAccess(ctx.viewer).portfolioById(exportRow.portfolioId);
    if (
      exportRow.status !== "ready" ||
      exportRow.expiresAt === null ||
      Date.parse(exportRow.expiresAt) <= Date.now()
    ) {
      throw new ApiFailure("not_found");
    }
    const state = fileState();
    const exportKey = found(state.exportKeys.get(exportRow.id));
    if (!state.objects.has(exportKey)) throw new ApiFailure("not_found");
    const fetchToken = globalThis.crypto.randomUUID();
    const expiresAt = new Date(
      Math.min(Date.now() + FETCH_TTL_MS, Date.parse(exportRow.expiresAt)),
    ).toISOString();
    state.fetchLinks.set(fetchToken, {
      key: exportKey,
      contentType: "application/zip",
      fileName: `portfolio-${exportRow.id}.zip`,
      expiresAt,
    });
    return ok(FileLinkSchema, { url: `${STORAGE_ORIGIN}/files/${fetchToken}`, expiresAt });
  }),
];

function findBytes(haystack: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = from; i <= haystack.byteLength - needle.byteLength; i += 1) {
    for (let j = 0; j < needle.byteLength; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

/** Parses RFC 7578 multipart/form-data bytes directly (avoids jsdom/undici `request.formData()` mismatch). */
async function parseMultipart(
  request: Request,
): Promise<{ fields: Map<string, string>; file: StoredObject | null } | null> {
  const ct = request.headers.get("content-type") ?? "";
  const match = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(ct);
  const boundary = match?.[1] ?? match?.[2];
  if (!boundary) return null;

  const raw = new Uint8Array(await request.arrayBuffer());
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const delim = enc.encode(`--${boundary}`);
  const sep = enc.encode("\r\n\r\n");
  const fields = new Map<string, string>();
  let file: StoredObject | null = null;

  let pos = findBytes(raw, delim, 0);
  while (pos >= 0) {
    pos += delim.byteLength;
    if (raw[pos] === 0x2d && raw[pos + 1] === 0x2d) break; // closing `--`
    if (raw[pos] === 0x0d && raw[pos + 1] === 0x0a) pos += 2;
    const headerEnd = findBytes(raw, sep, pos);
    if (headerEnd < 0) break;
    const headersText = dec.decode(raw.subarray(pos, headerEnd));
    const bodyStart = headerEnd + sep.byteLength;
    const nextDelim = findBytes(raw, delim, bodyStart);
    if (nextDelim < 0) break;
    const bodyEnd =
      nextDelim >= 2 && raw[nextDelim - 2] === 0x0d && raw[nextDelim - 1] === 0x0a
        ? nextDelim - 2
        : nextDelim;
    const nameMatch = /name="([^"]+)"/i.exec(headersText);
    const name = nameMatch?.[1];
    const partBytes = raw.slice(bodyStart, bodyEnd);
    if (name === "file") {
      const typeMatch = /^content-type:\s*([^\r\n;]+)/im.exec(headersText);
      file = { bytes: partBytes, contentType: typeMatch?.[1]?.trim() ?? "" };
    } else if (name) {
      fields.set(name, dec.decode(partBytes));
    }
    pos = nextDelim;
  }
  return { fields, file };
}

/** Signed storage endpoints (`https://storage.invalid/...`); mounted in MSW, excluded from `/api/v1` route export. */
export const m91StorageHandlers = [
  http.post(`${STORAGE_ORIGIN}/uploads/:token`, async ({ request, params }) => {
    const state = fileState();
    const form = state.uploadForms.get(String(params["token"]));
    if (!form || Date.parse(form.expiresAt) <= Date.now()) {
      return new HttpResponse(null, { status: 403 });
    }
    const parsed = await parseMultipart(request);
    if (!parsed) return new HttpResponse(null, { status: 400 });
    if (parsed.fields.get("key") !== form.key) return new HttpResponse(null, { status: 403 });
    if (!parsed.file) return new HttpResponse(null, { status: 400 });
    const contentType = parsed.fields.get("Content-Type") ?? parsed.file.contentType;
    state.objects.set(form.key, { bytes: parsed.file.bytes, contentType });
    return new HttpResponse(null, { status: 204 });
  }),
  http.get(`${STORAGE_ORIGIN}/files/:token`, ({ params }) => {
    const state = fileState();
    const grant = state.fetchLinks.get(String(params["token"]));
    if (!grant || Date.parse(grant.expiresAt) <= Date.now()) {
      return new HttpResponse(null, { status: 403 });
    }
    const obj = state.objects.get(grant.key);
    if (!obj) return new HttpResponse(null, { status: 404 });
    return new HttpResponse(new Uint8Array(obj.bytes), {
      status: 200,
      headers: {
        "Content-Type": grant.contentType,
        "Content-Disposition": `attachment; filename="${grant.fileName}"`,
      },
    });
  }),
];
