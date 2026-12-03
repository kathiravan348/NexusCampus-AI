import {
  CredentialTemplateSchema,
  CredentialVerificationSchema,
  IssuedCredentialSchema,
  HiddenCredentialsSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CredentialIssueInput,
  type CredentialRevokeInput,
  type CredentialShareInput,
} from "@nexus/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_BASE } from "../config";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const templatePage = pageSchema(CredentialTemplateSchema);
const credentialPage = pageSchema(IssuedCredentialSchema);

export function useCredentialTemplates() {
  return useScopedQuery(
    (s) => queryKeys.m45.templates(s),
    (c, signal) => c.get("/credential-templates", templatePage, all, { signal }),
  );
}

export function useIssuedCredentials() {
  return useScopedQuery(
    (s) => queryKeys.m45.issuedCredentials(s),
    (c, signal) => c.get("/issued-credentials", credentialPage, all, { signal }),
  );
}

export function useIssuedCredential(credentialId: string) {
  return useScopedQuery(
    (s) => queryKeys.m45.issuedCredential(s, credentialId),
    (c, signal) =>
      c.get(
        `/issued-credentials/${encodeURIComponent(credentialId)}`,
        IssuedCredentialSchema,
        undefined,
        { signal },
      ),
  );
}

export function useCredentialVerification(code: string) {
  return useQuery({
    queryKey: queryKeys.m45.verification(code),
    enabled: code.length > 0,
    queryFn: async ({ signal }) => {
      const url = new URL(
        `${API_BASE}/credential-verifications/${encodeURIComponent(code)}`,
        window.location.origin,
      );
      const response = await fetch(url, { credentials: "omit", signal });
      if (!response.ok) throw new Error(`Credential verification failed (${response.status})`);
      return CredentialVerificationSchema.parse(await response.json());
    },
  });
}

/** The signed-in learner's own hidden credential ids (NEX-312). */
export function useHiddenCredentials() {
  return useScopedQuery(
    (s) => queryKeys.m45.hidden(s),
    (c, signal) =>
      c.get("/issued-credentials/hidden", HiddenCredentialsSchema, undefined, { signal }),
  );
}

/** Credential writes (NEX-312, D111): online only, a new `Idempotency-Key` per call. */
function useM45Write<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
  verificationCodeOf: (result: Result) => string | null = () => null,
) {
  const { client, scope } = useServices();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (input: Input) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const result = await send(client, input, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      const code = verificationCodeOf(result);
      await Promise.all([
        // Lists, details and hidden ids share the `issued-credentials` prefix.
        qc.invalidateQueries({ queryKey: queryKeys.m45.issuedCredentials(scope).slice(0, -1) }),
        code === null
          ? Promise.resolve()
          : qc.invalidateQueries({ queryKey: queryKeys.m45.verification(code) }),
      ]);
      return result;
    },
  });
}

export function useIssueCredential() {
  return useM45Write((client, input: CredentialIssueInput, options) =>
    client.send("POST", "/issued-credentials", input, IssuedCredentialSchema, options),
  );
}

export function useRevokeCredential() {
  return useM45Write(
    (
      client,
      { credentialId, input }: { credentialId: string; input: CredentialRevokeInput },
      options,
    ) =>
      client.send(
        "POST",
        `/issued-credentials/${encodeURIComponent(credentialId)}/revoke`,
        input,
        IssuedCredentialSchema,
        options,
      ),
    (credential) => credential.verificationCode,
  );
}

export function useShareCredential() {
  return useM45Write(
    (
      client,
      { credentialId, input }: { credentialId: string; input: CredentialShareInput },
      options,
    ) =>
      client.send(
        "POST",
        `/issued-credentials/${encodeURIComponent(credentialId)}/share`,
        input,
        HiddenCredentialsSchema,
        options,
      ),
  );
}
