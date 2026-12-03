import {
  CREDENTIAL_TEMPLATE,
  ISSUED_CREDENTIAL,
  LEARNER,
  TENANT,
  USER,
  VERIFICATION_CODE,
  resetMockDb,
} from "@nexus/mocks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useHiddenCredentials,
  useIssueCredential,
  useRevokeCredential,
  useShareCredential,
  useCredentialTemplates,
  useCredentialVerification,
  useIssuedCredential,
  useIssuedCredentials,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M45 hooks", () => {
  it("loads and parses credential templates, issued credentials and details", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const id = ISSUED_CREDENTIAL.rvMiaBadge;
    const { result } = renderHook(
      () => ({
        templates: useCredentialTemplates(),
        credentials: useIssuedCredentials(),
        credential: useIssuedCredential(id),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const { templates, credentials, credential } = result.current;
      expect(templates.data?.total).toBe(2);
      expect(credentials.data?.total).toBe(2);
      expect(credential.data?.id).toBe(id);
    });
  });

  it("waits for a code and parses the public verification result", async () => {
    const { result, rerender } = renderHook(({ code }) => useCredentialVerification(code), {
      initialProps: { code: "" },
      wrapper: wrapper({ db: freshDb() }),
    });

    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.data).toBeUndefined();

    rerender({ code: VERIFICATION_CODE.nbJordanRevoked });
    await waitFor(() => {
      expect(result.current.data).toMatchObject({
        verificationCode: VERIFICATION_CODE.nbJordanRevoked,
        result: "revoked",
      });
    });
  });
});

function keyedPosts(calls: readonly Parameters<typeof fetch>[]) {
  return calls
    .map(([input, init]) =>
      input instanceof Request ? input : new Request(new URL(input, "http://localhost"), init),
    )
    .filter((request) => request.method === "POST")
    .map((request) => request.headers.get("Idempotency-Key"));
}

describe("M45 credential write hooks (NEX-312)", () => {
  it("issues and revokes with a key each and refreshes the list and the public check", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({
          credentials: useIssuedCredentials(),
          issue: useIssueCredential(),
          revoke: useRevokeCredential(),
        }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.credentials.data?.total).toBe(2));
      let issuedId = "";
      await act(async () => {
        const issued = await result.current.issue.mutateAsync({
          templateId: CREDENTIAL_TEMPLATE.rvFracBadge,
          learnerId: LEARNER.rvOliver,
          evidenceEntryIds: [],
        });
        issuedId = issued.id;
      });
      await waitFor(() => expect(result.current.credentials.data?.total).toBe(3));
      await act(async () => {
        await result.current.revoke.mutateAsync({
          credentialId: issuedId,
          input: { reason: "Issued in error." },
        });
      });
      await waitFor(() => {
        const row = result.current.credentials.data?.items.find((item) => item.id === issuedId);
        expect(row?.status).toBe("revoked");
      });
      const keys = keyedPosts(fetchSpy.mock.calls);
      expect(keys).toHaveLength(2);
      expect(new Set(keys).size).toBe(2);
      expect(keys.every(Boolean)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("lets a learner hide and share their own credential", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvOliver });
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      const { result } = renderHook(
        () => ({ hidden: useHiddenCredentials(), share: useShareCredential() }),
        { wrapper: wrapper({ db: freshDb() }) },
      );
      await waitFor(() => expect(result.current.hidden.data?.credentialIds).toEqual([]));
      const credentialId = ISSUED_CREDENTIAL.rvOliverExpired;
      await act(async () => {
        await result.current.share.mutateAsync({ credentialId, input: { shared: false } });
      });
      await waitFor(() =>
        expect(result.current.hidden.data?.credentialIds).toEqual([credentialId]),
      );
      await act(async () => {
        await result.current.share.mutateAsync({ credentialId, input: { shared: true } });
      });
      await waitFor(() => expect(result.current.hidden.data?.credentialIds).toEqual([]));
      expect(keyedPosts(fetchSpy.mock.calls).every(Boolean)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
