import {
  CredentialVerificationSchema,
  HiddenCredentialsSchema,
  IssuedCredentialSchema,
  pageSchema,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MOCK_HEADER, tenantDate } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  CREDENTIAL_TEMPLATE as CT,
  ISSUED_CREDENTIAL as IC,
  LEARNER,
  PERSON,
  PORTFOLIO_ENTRY,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const nb = TENANT.northbridge;
const rv = TENANT.riverside;
const asRiverside = { user: USER.rvHelen, tenant: rv };

interface SendOptions {
  user?: string;
  tenant?: string;
  key?: string | null;
}

function send(path: string, body: unknown, options: SendOptions = {}) {
  const { user = USER.nbRobert, tenant = nb, key = globalThis.crypto.randomUUID() } = options;
  const headers: Record<string, string> = {
    [MOCK_HEADER.tenant]: tenant,
    [MOCK_HEADER.user]: user,
    "Content-Type": "application/json",
  };
  if (key !== null) headers["Idempotency-Key"] = key;
  return fetch(`http://localhost/api/v1${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? null : JSON.stringify(body),
  });
}

function read(path: string, user: string, tenant: string) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenant, [MOCK_HEADER.user]: user },
  });
}

async function verify(code: string) {
  const res = await fetch(`http://localhost/api/v1/credential-verifications/${code}`);
  return CredentialVerificationSchema.parse(await res.json());
}

const issueBody = (templateId: string, learnerId: string, evidenceEntryIds: string[] = []) => ({
  templateId,
  learnerId,
  evidenceEntryIds,
});
const credential = (id: string) => mockDb.issuedCredentials.find((row) => row.id === id)!;
const graceUser = () => mockDb.users.find((row) => row.personId === PERSON.rvGrace)!.id;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  vi.useRealTimers();
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M45 credential writes — staff", () => {
  it("issues a verifiable credential, then revokes it, with key replays", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-21T03:00:00Z"));
    const key = globalThis.crypto.randomUUID();
    const body = issueBody(CT.nbCsMicro, LEARNER.nbJordan);
    const res = await send("/issued-credentials", body, { key });
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toMatch(/@|PRIVATE KEY|privateKey/);
    const issued = IssuedCredentialSchema.parse(JSON.parse(text));
    expect(issued).toMatchObject({
      status: "issued",
      format: "w3c_vc",
      issuerId: "did:web:northbridge.example.edu",
      statusListIndex: 2,
      expiresAt: "2029-11-21T03:00:00.000Z",
      proof: { verificationMethod: "did:web:northbridge.example.edu#key-1" },
    });
    expect(issued.recipientIdentityHash).not.toContain(LEARNER.nbJordan);
    expect(await verify(issued.verificationCode)).toMatchObject({
      result: "valid",
      issuedOn: "2026-11-20",
      expiresOn: "2029-11-20",
    });
    const replay = await send("/issued-credentials", body, { key });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(issued);

    const revokeKey = globalThis.crypto.randomUUID();
    const path = `/issued-credentials/${issued.id}/revoke`;
    const revoked = await send(
      path,
      { reason: "Issued to the wrong learner." },
      { key: revokeKey },
    );
    expect(revoked.status).toBe(200);
    expect(await revoked.json()).toMatchObject({
      status: "revoked",
      revokedReason: "Issued to the wrong learner.",
    });
    expect((await verify(issued.verificationCode)).result).toBe("revoked");
    expect((await send(path, { reason: "Again" }, { key: revokeKey })).status).toBe(200);
    expect((await send(path, { reason: "Again" })).status).toBe(409);
    expect(
      (await send(`/issued-credentials/${IC.rvOliverExpired}/revoke`, { reason: "x" }, asRiverside))
        .status,
    ).toBe(409);
  });

  it("issues with the learner's own evidence and a PDF-only template without proof", async () => {
    const withEvidence = await send(
      "/issued-credentials",
      issueBody(CT.rvFracBadge, LEARNER.rvMia, [PORTFOLIO_ENTRY.reflection]),
      asRiverside,
    );
    expect(withEvidence.status).toBe(201);
    expect(await withEvidence.json()).toMatchObject({
      evidenceEntryIds: [PORTFOLIO_ENTRY.reflection],
      // Riverside's only verifiable credential (Mia's badge) holds index 0; Oliver's is PDF only.
      statusListIndex: 1,
    });
    const otherEvidence = issueBody(CT.rvFracBadge, LEARNER.rvOliver, [PORTFOLIO_ENTRY.reflection]);
    expect((await send("/issued-credentials", otherEvidence, asRiverside)).status).toBe(409);

    const pdf = issueBody(CT.rvSafetyCert, LEARNER.rvOliver);
    expect((await send("/issued-credentials", pdf, asRiverside)).status).toBe(409); // retired
    const template = mockDb.credentialTemplates.find((row) => row.id === CT.rvSafetyCert)!;
    mockDb.credentialTemplates[mockDb.credentialTemplates.indexOf(template)] = {
      ...template,
      status: "active",
    };
    const res = await send("/issued-credentials", pdf, asRiverside);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      format: "pdf_only",
      proof: null,
      statusListIndex: null,
    });
    expect(
      (await send("/issued-credentials", issueBody(CT.nbBscsDiploma, LEARNER.nbJordan))).status,
    ).toBe(409); // draft
  });

  it("rejects invalid bodies without echoing input, and unknown ids after them", async () => {
    const secret = "learner@family.test";
    for (const body of [
      { ...issueBody(CT.nbCsMicro, LEARNER.nbJordan), recipientIdentityHash: secret },
      { templateId: secret },
      undefined,
    ]) {
      const res = await send("/issued-credentials", body);
      expect(res.status).toBe(422);
      const text = await res.text();
      expect(text).toContain("Invalid credential field");
      expect(text).not.toContain(secret);
    }
    const revoke = `/issued-credentials/${IC.nbAidenHidden}/revoke`;
    expect((await send(revoke, { reason: "   " })).status).toBe(422);
    expect(
      (await send("/issued-credentials", issueBody(CT.rvFracBadge, LEARNER.nbJordan))).status,
    ).toBe(404);
    expect((await send("/issued-credentials", issueBody(CT.nbCsMicro, LEARNER.rvMia))).status).toBe(
      404,
    );
    expect(credential(IC.nbAidenHidden).status).toBe("issued");
  });
});

describe("M45 credential writes — learner share", () => {
  it("hides and shares a learner's own credential in the family view", async () => {
    const asOliver = { user: USER.rvOliver, tenant: rv };
    const familyView = async () =>
      pageSchema(IssuedCredentialSchema)
        .parse(await (await read("/issued-credentials", graceUser(), rv)).json())
        .items.map((row) => row.id);
    const hidden = async () =>
      HiddenCredentialsSchema.parse(
        await (await read("/issued-credentials/hidden", USER.rvOliver, rv)).json(),
      ).credentialIds;
    expect(await familyView()).toContain(IC.rvOliverExpired);
    expect(await hidden()).toEqual([]);

    const key = globalThis.crypto.randomUUID();
    const path = `/issued-credentials/${IC.rvOliverExpired}/share`;
    const hide = await send(path, { shared: false }, { ...asOliver, key });
    expect(hide.status).toBe(200);
    expect(await hide.json()).toEqual({ credentialIds: [IC.rvOliverExpired] });
    expect(await familyView()).not.toContain(IC.rvOliverExpired);
    expect((await send(path, { shared: true }, { ...asOliver, key })).status).toBe(200);
    expect(await hidden()).toEqual([IC.rvOliverExpired]);
    expect((await send(path, { shared: false }, asOliver)).status).toBe(200);
    expect(mockDb.hiddenCredentialIds.filter((id) => id === IC.rvOliverExpired)).toHaveLength(1);

    expect((await send(path, { shared: true }, asOliver)).status).toBe(200);
    expect(await familyView()).toContain(IC.rvOliverExpired);
    expect(
      (await send(`/issued-credentials/${IC.rvMiaBadge}/share`, { shared: false }, asOliver))
        .status,
    ).toBe(404);
    // Staff have no learner profile; guardians cannot hide a child's credential.
    expect((await send(path, { shared: false }, asRiverside)).status).toBe(403);
    expect((await send(path, { shared: false }, { user: graceUser(), tenant: rv })).status).toBe(
      403,
    );
  });
});

describe("M45 credential writes — deny", () => {
  const routes = [
    ["/issued-credentials", issueBody(CT.nbCsMicro, LEARNER.nbJordan)],
    [`/issued-credentials/${IC.nbAidenHidden}/revoke`, { reason: "Error" }],
  ] as const;

  it("denies teachers, guardians and learners, and a tenant without M45 first", async () => {
    for (const [path, body] of routes) {
      for (const user of [USER.nbElena, USER.nbPatricia, USER.nbJordan]) {
        const res = await send(path, body, { user });
        expect(res.status).toBe(403);
        expect(await res.json()).toMatchObject({ error: { code: "forbidden" } });
      }
    }
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => row.tenantId !== nb || row.moduleId !== "M45",
    );
    for (const [path, body] of routes) {
      const off = await send(path, body);
      expect(off.status).toBe(403);
      expect(await off.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
    expect(credential(IC.nbAidenHidden).status).toBe("issued");
  });

  it("denies a staff profile that ended yesterday in the institution's zone (D103)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-21T03:00:00Z"));
    expect(tenantDate(nb)).toBe("2026-11-20");
    const profile = mockDb.roleProfiles.find(
      (row) => row.tenantId === nb && row.kind === "staff" && row.personId === PERSON.nbRobert,
    )!;
    mockDb.roleProfiles[mockDb.roleProfiles.indexOf(profile)] = {
      ...profile,
      effectiveFrom: "2026-01-01",
      effectiveTo: "2026-11-19",
    };
    for (const [path, body] of routes) {
      expect((await send(path, body)).status).toBe(403);
    }
  });

  it("hides other tenants' credentials and needs an Idempotency-Key", async () => {
    expect(
      (await send(`/issued-credentials/${IC.rvMiaBadge}/revoke`, { reason: "x" })).status,
    ).toBe(404);
    for (const [path, body] of routes) {
      expect((await send(path, body, { key: null })).status).toBe(400);
    }
    expect(mockDb.issuedCredentials.filter((row) => row.tenantId === nb)).toHaveLength(2);
  });
});
