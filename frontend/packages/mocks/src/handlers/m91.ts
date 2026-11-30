import {
  ConsentSchema,
  LearnerMediaConsentSchema,
  MediaConsentAnswerSchema,
  MediaItemSchema,
  PortfolioEntrySchema,
  PortfolioExportSchema,
  PortfolioSchema,
  pageSchema,
  type LearnerMediaConsent,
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
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { ownLearnerIds } from "./m37";
import { API_BASE, found, get, list, ok, param } from "./route";

const MEDIA = { module: "M91", permission: "m91.media.read" } as const;
const PORTFOLIO = { module: "M91", permission: "m91.portfolio.read" } as const;
const INVALID_FIELD = "Invalid media consent field";

type AnswerReplayMap = Map<string, LearnerMediaConsent>;
const answerReplays = new WeakMap<readonly LearnerMediaConsent[], AnswerReplayMap>();

function invalidFields(paths: string[]): Response {
  return apiError(
    422,
    "invalid_request",
    paths.map((path) => ({ path, message: INVALID_FIELD })),
  );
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
  const today = new Date().toISOString().slice(0, 10);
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
  const mediaConsents = new Map(
    ofTenant(mockDb.learnerMediaConsents, tenantId).map((row) => [row.learnerId, row]),
  );
  const consents = new Map(ofTenant(mockDb.consents, tenantId).map((row) => [row.id, row]));
  for (const learnerId of item.taggedLearnerIds) {
    const learnerConsent = mediaConsents.get(learnerId);
    // Deny by default: no consent row for a tagged learner means not cleared.
    if (!learnerConsent || learnerConsent.status !== "allowed") return false;
    if (learnerConsent.consentId !== null) {
      const sourceConsent = consents.get(learnerConsent.consentId);
      if (!sourceConsent || sourceConsent.status !== "granted") return false;
    }
  }
  return true;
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

export const m91Handlers = [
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
];
