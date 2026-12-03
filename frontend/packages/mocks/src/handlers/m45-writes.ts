import {
  CredentialIssueInputSchema,
  CredentialRevokeInputSchema,
  CredentialShareInputSchema,
  CredentialVerificationSchema,
  HiddenCredentialsSchema,
  IssuedCredentialSchema,
  type CredentialVerification,
  type IssuedCredential,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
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
import { API_BASE, found, get, ok } from "./route";

/**
 * M45 writes (NEX-312, D111): staff issue and revoke credentials; a learner shares or hides their own from the family
 * view. The mock holds no key material: a proof only references the institution's public key (`<did>#key-1`), as the
 * fixtures do; real signing with OpenBao keys and status-list publishing are backend work (NEX-297, D46).
 */

const READ = "m45.credential.read";
const ISSUE = "m45.credential.issue";
const INVALID_FIELD = "Invalid credential field";
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

type Profile = (typeof mockDb.roleProfiles)[number];
const writeKeys = new WeakMap<IssuedCredential, Set<string>>();
/** Share replay keys per hidden-id table, so a mock-database reset clears them too. */
const shareKeys = new WeakMap<object, Map<string, string>>();

interface WriteContext {
  viewer: Viewer;
  profileId: string;
  now: Date;
  raw: unknown;
  key: () => string;
}

function isActive(row: Profile, personId: string, today: string): boolean {
  return (
    row.personId === personId &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  const details = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: INVALID_FIELD,
  }));
  return apiError(422, "invalid_request", details);
}

async function writeM45(
  request: Request,
  needs: { permission: string; profile: "staff" | "learner" },
  action: (ctx: WriteContext) => Response | Promise<Response>,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M45")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(READ)) throw new ApiFailure("forbidden");
    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const profile = ofTenant(mockDb.roleProfiles, viewer.tenantId).find(
      (row) => row.kind === needs.profile && isActive(row, viewer.personId, today),
    );
    if (!viewer.permissions.has(needs.permission) || !profile) throw new ApiFailure("forbidden");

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
    return await action({ viewer, profileId: profile.id, now, raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function randomCode(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => CODE_CHARS[byte % CODE_CHARS.length]).join("");
}

/** A salted SHA-256 of the learner id (Open Badges `IdentityObject`); never an email. */
async function identityHash(learnerId: string): Promise<string> {
  const salt = globalThis.crypto.randomUUID();
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${salt}:${learnerId}`),
  );
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0"));
  return `sha256$${hex.join("")}`;
}

function issuerOf(tenantId: string): string {
  const known = ofTenant(mockDb.issuedCredentials, tenantId)[0]?.issuerId;
  return known ?? `did:web:${tenantId}.credentials.example`;
}

function addMonths(at: Date, months: number): Date {
  const next = new Date(at);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next;
}

function setVerification(code: string, next: CredentialVerification): void {
  const index = mockDb.credentialVerifications.findIndex((row) => row.verificationCode === code);
  if (index === -1) mockDb.credentialVerifications.push(next);
  else mockDb.credentialVerifications[index] = next;
}

async function issueCredential(ctx: WriteContext): Promise<Response> {
  const { tenantId } = ctx.viewer;
  const key = ctx.key();
  const saved = ofTenant(mockDb.issuedCredentials, tenantId).find((row) =>
    writeKeys.get(row)?.has(key),
  );
  if (saved) return HttpResponse.json(saved);

  const parsed = CredentialIssueInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const input = parsed.data;
  const template = found(
    ofTenant(mockDb.credentialTemplates, tenantId).find((row) => row.id === input.templateId),
  );
  const learner = found(
    ofTenant(mockDb.learners, tenantId).find((row) => row.id === input.learnerId),
  );
  const portfolios = new Set(
    ofTenant(mockDb.portfolios, tenantId)
      .filter((row) => row.learnerId === learner.id)
      .map((row) => row.id),
  );
  const evidenceOk = input.evidenceEntryIds.every((id) =>
    ofTenant(mockDb.portfolioEntries, tenantId).some(
      (row) => row.id === id && portfolios.has(row.portfolioId),
    ),
  );
  if (template.status !== "active" || !evidenceOk) throw new ApiFailure("conflict");

  const issuer = issuerOf(tenantId);
  const issuedAt = ctx.now.toISOString();
  const verifiable = template.format !== "pdf_only";
  const indexes = ofTenant(mockDb.issuedCredentials, tenantId).flatMap((row) =>
    row.statusListIndex === null ? [] : [row.statusListIndex],
  );
  const expiresAt =
    template.validityMonths === null ? null : addMonths(ctx.now, template.validityMonths);
  const credential = IssuedCredentialSchema.parse({
    id: `icr-${globalThis.crypto.randomUUID()}`,
    tenantId,
    templateId: template.id,
    learnerId: learner.id,
    format: template.format,
    credentialUri: `urn:uuid:${globalThis.crypto.randomUUID()}`,
    issuerId: issuer,
    recipientIdentityHash: await identityHash(learner.id),
    issuedAt,
    expiresAt: expiresAt?.toISOString() ?? null,
    status: "issued",
    revokedAt: null,
    revokedReason: null,
    verificationCode: randomCode(),
    statusListIndex: verifiable ? Math.max(-1, ...indexes) + 1 : null,
    proof: verifiable
      ? { type: "DataIntegrityProof", verificationMethod: `${issuer}#key-1`, created: issuedAt }
      : null,
    evidenceEntryIds: input.evidenceEntryIds,
    issuedByStaffProfileId: ctx.profileId,
  });
  const institution = found(
    ofTenant(mockDb.institutions, tenantId).find((row) => row.id === template.institutionId),
  );
  setVerification(
    credential.verificationCode,
    CredentialVerificationSchema.parse({
      verificationCode: credential.verificationCode,
      result: "valid",
      kind: template.kind,
      credentialName: template.name,
      institutionName: institution.name,
      issuedOn: tenantDate(tenantId, ctx.now),
      expiresOn: expiresAt === null ? null : tenantDate(tenantId, expiresAt),
    }),
  );
  writeKeys.set(credential, new Set([key]));
  mockDb.issuedCredentials.push(credential);
  return HttpResponse.json(credential, { status: 201 });
}

function revokeCredential(ctx: WriteContext, credentialId: unknown): Response {
  const credential = found(
    ofTenant(mockDb.issuedCredentials, ctx.viewer.tenantId).find((row) => row.id === credentialId),
  );
  const key = ctx.key();
  if (writeKeys.get(credential)?.has(key)) return HttpResponse.json(credential);
  const parsed = CredentialRevokeInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  if (credential.status !== "issued") throw new ApiFailure("conflict");

  const revoked = IssuedCredentialSchema.parse({
    ...credential,
    status: "revoked",
    revokedAt: ctx.now.toISOString(),
    revokedReason: parsed.data.reason,
  });
  const keys = writeKeys.get(credential) ?? new Set<string>();
  keys.add(key);
  writeKeys.set(revoked, keys);
  mockDb.issuedCredentials[mockDb.issuedCredentials.indexOf(credential)] = revoked;
  const verification = mockDb.credentialVerifications.find(
    (row) => row.verificationCode === credential.verificationCode,
  );
  if (verification) {
    setVerification(
      credential.verificationCode,
      CredentialVerificationSchema.parse({ ...verification, result: "revoked" }),
    );
  }
  return HttpResponse.json(revoked);
}

function ownLearnerIds(viewer: Viewer): Set<string> {
  return new Set(
    ofTenant(mockDb.learners, viewer.tenantId)
      .filter((row) => row.personId === viewer.personId)
      .map((row) => row.id),
  );
}

function hiddenOf(viewer: Viewer) {
  const own = ownLearnerIds(viewer);
  const credentialIds = ofTenant(mockDb.issuedCredentials, viewer.tenantId)
    .filter((row) => own.has(row.learnerId) && mockDb.hiddenCredentialIds.includes(row.id))
    .map((row) => row.id);
  return HiddenCredentialsSchema.parse({ credentialIds });
}

function shareCredential(ctx: WriteContext, credentialId: unknown): Response {
  const own = ownLearnerIds(ctx.viewer);
  const credential = found(
    ofTenant(mockDb.issuedCredentials, ctx.viewer.tenantId).find(
      (row) => row.id === credentialId && own.has(row.learnerId),
    ),
  );
  const key = ctx.key();
  const replays = shareKeys.get(mockDb.hiddenCredentialIds) ?? new Map<string, string>();
  shareKeys.set(mockDb.hiddenCredentialIds, replays);
  if (replays.get(key) === credential.id) return HttpResponse.json(hiddenOf(ctx.viewer));
  const parsed = CredentialShareInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);

  const hidden = mockDb.hiddenCredentialIds;
  const at = hidden.indexOf(credential.id);
  if (!parsed.data.shared && at === -1) hidden.push(credential.id);
  if (parsed.data.shared && at !== -1) hidden.splice(at, 1);
  replays.set(key, credential.id);
  return HttpResponse.json(hiddenOf(ctx.viewer));
}

const STAFF = { permission: ISSUE, profile: "staff" } as const;
const LEARNER = { permission: READ, profile: "learner" } as const;

export const m45WriteHandlers = [
  // Registered before the M45 reads so `/issued-credentials/hidden` is not read as a credential id.
  get("/issued-credentials/hidden", { module: "M45", permission: READ }, ({ viewer }) =>
    ok(HiddenCredentialsSchema, hiddenOf(viewer)),
  ),
  http.post(`*${API_BASE}/issued-credentials`, ({ request }) =>
    writeM45(request, STAFF, (ctx) => issueCredential(ctx)),
  ),
  http.post(`*${API_BASE}/issued-credentials/:id/revoke`, ({ request, params }) =>
    writeM45(request, STAFF, (ctx) => revokeCredential(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/issued-credentials/:id/share`, ({ request, params }) =>
    writeM45(request, LEARNER, (ctx) => shareCredential(ctx, params["id"])),
  ),
];
