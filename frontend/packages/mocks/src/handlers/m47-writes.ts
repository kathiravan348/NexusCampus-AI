import {
  ApplicantSchema,
  ApplicantStageMoveInputSchema,
  CvScreeningDecisionInputSchema,
  CvScreeningSuggestionSchema,
  OfferResponseInputSchema,
  OfferSchema,
  type ApplicantStage,
} from "@nexus/contracts";
import { HttpResponse, http, type JsonBodyType } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found } from "./route";

/**
 * M47 recruitment writes (NEX-415, D140, D162): applicant stage moves, human decisions on AI CV
 * screening suggestions (A-4 — never changes the applicant's stage) and offer send / response /
 * withdraw. Online only (L1); every write requires an `Idempotency-Key`.
 */

const MANAGE = "m47.recruitment.manage";
const DECIDE_SCREENING = "m47.screening.decide";
const INVALID_FIELD = "Invalid recruitment field";

const NEXT_STAGE: Readonly<Partial<Record<ApplicantStage, ApplicantStage>>> = {
  applied: "screening",
  screening: "interview",
  interview: "offer",
  offer: "hired",
};

/** Idempotency replay map keyed per mockDb table so `resetMockDb()` clears replays too. */
const replayCache = new WeakMap<object, Map<string, JsonBodyType>>();

interface WriteContext {
  readonly viewer: Viewer;
  readonly now: Date;
  readonly raw: unknown;
  readonly key: () => string;
}

function replaysFor(table: object): Map<string, JsonBodyType> {
  let map = replayCache.get(table);
  if (!map) {
    map = new Map<string, JsonBodyType>();
    replayCache.set(table, map);
  }
  return map;
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  const details = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: INVALID_FIELD,
  }));
  return apiError(422, "invalid_request", details);
}

function ownActiveStaffProfileId(viewer: Viewer, now: Date): string | null {
  const today = tenantDate(viewer.tenantId, now);
  return (
    ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (profile) =>
        profile.kind === "staff" &&
        profile.personId === viewer.personId &&
        profile.status === "active" &&
        profile.effectiveFrom <= today &&
        (profile.effectiveTo === null || profile.effectiveTo >= today),
    )?.id ?? null
  );
}

function saveRow<T extends JsonBodyType>(table: T[], previous: T, next: T, key: string): Response {
  table[table.indexOf(previous)] = next;
  replaysFor(table).set(key, next);
  return HttpResponse.json(next);
}

async function writeM47(
  request: Request,
  permission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M47")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(permission)) throw new ApiFailure("forbidden");
    const now = new Date();
    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    return action({ viewer, now, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function moveApplicantStage(ctx: WriteContext, applicantId: unknown): Response {
  const { tenantId } = ctx.viewer;
  const applicant = found(
    ofTenant(mockDb.applicants, tenantId).find((row) => row.id === applicantId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.applicants).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);

  const parsed = ApplicantStageMoveInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { stage, rejectionReason } = parsed.data;

  const expectedNext = NEXT_STAGE[applicant.stage];
  if (expectedNext === undefined) throw new ApiFailure("conflict");

  const allowed = stage === expectedNext || stage === "rejected" || stage === "withdrawn";
  if (!allowed) throw new ApiFailure("conflict");

  if (stage === "hired") {
    const hasAcceptedOffer = ofTenant(mockDb.offers, tenantId).some(
      (offer) => offer.applicantId === applicant.id && offer.status === "accepted",
    );
    if (!hasAcceptedOffer) throw new ApiFailure("conflict");
  }

  const next = ApplicantSchema.parse({
    ...applicant,
    stage,
    rejectionReason,
    updatedAt: ctx.now.toISOString(),
  });
  return saveRow(mockDb.applicants, applicant, next, key);
}

function decideCvScreening(ctx: WriteContext, suggestionId: unknown): Response {
  const staffProfileId = ownActiveStaffProfileId(ctx.viewer, ctx.now);
  if (staffProfileId === null) throw new ApiFailure("forbidden");

  const suggestion = found(
    ofTenant(mockDb.cvScreeningSuggestions, ctx.viewer.tenantId).find(
      (row) => row.id === suggestionId,
    ),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.cvScreeningSuggestions).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);

  const parsed = CvScreeningDecisionInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (suggestion.decision !== "pending") throw new ApiFailure("conflict");

  const next = CvScreeningSuggestionSchema.parse({
    ...suggestion,
    decision: parsed.data.decision,
    decidedByStaffProfileId: staffProfileId,
    decidedAt: ctx.now.toISOString(),
  });
  return saveRow(mockDb.cvScreeningSuggestions, suggestion, next, key);
}

function sendOffer(ctx: WriteContext, offerId: unknown): Response {
  const offer = found(
    ofTenant(mockDb.offers, ctx.viewer.tenantId).find((row) => row.id === offerId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.offers).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);
  if (offer.status !== "draft") throw new ApiFailure("conflict");

  const at = ctx.now.toISOString();
  const next = OfferSchema.parse({
    ...offer,
    status: "sent",
    sentAt: at,
    updatedAt: at,
  });
  return saveRow(mockDb.offers, offer, next, key);
}

function recordOfferResponse(ctx: WriteContext, offerId: unknown): Response {
  const offer = found(
    ofTenant(mockDb.offers, ctx.viewer.tenantId).find((row) => row.id === offerId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.offers).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);

  const parsed = OfferResponseInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (offer.status !== "sent") throw new ApiFailure("conflict");

  const at = ctx.now.toISOString();
  const next = OfferSchema.parse({
    ...offer,
    status: parsed.data.status,
    respondedAt: at,
    updatedAt: at,
  });
  return saveRow(mockDb.offers, offer, next, key);
}

function withdrawOffer(ctx: WriteContext, offerId: unknown): Response {
  const offer = found(
    ofTenant(mockDb.offers, ctx.viewer.tenantId).find((row) => row.id === offerId),
  );
  const key = ctx.key();
  const cached = replaysFor(mockDb.offers).get(key);
  if (cached !== undefined) return HttpResponse.json(cached);
  if (offer.status !== "sent") throw new ApiFailure("conflict");

  const next = OfferSchema.parse({
    ...offer,
    status: "withdrawn",
    updatedAt: ctx.now.toISOString(),
  });
  return saveRow(mockDb.offers, offer, next, key);
}

export const m47WriteHandlers = [
  http.post(`*${API_BASE}/applicants/:id/stage`, ({ request, params }) =>
    writeM47(request, MANAGE, (ctx) => moveApplicantStage(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/cv-screening-suggestions/:id/decision`, ({ request, params }) =>
    writeM47(request, DECIDE_SCREENING, (ctx) => decideCvScreening(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/offers/:id/send`, ({ request, params }) =>
    writeM47(request, MANAGE, (ctx) => sendOffer(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/offers/:id/response`, ({ request, params }) =>
    writeM47(request, MANAGE, (ctx) => recordOfferResponse(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/offers/:id/withdraw`, ({ request, params }) =>
    writeM47(request, MANAGE, (ctx) => withdrawOffer(ctx, params["id"])),
  ),
];
