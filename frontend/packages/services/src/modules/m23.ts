import {
  DocumentPrintSchema,
  IdCardPrintSchema,
  IssuedDocumentReadSchema,
  IssuedDocumentSchema,
  PAGE_SIZE_MAX,
  pageSchema,
  type CertificateInput,
  type IdCardPrintInput,
  type IssuedDocumentRevokeInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const IssuedDocumentPage = pageSchema(IssuedDocumentReadSchema);

export function useIssuedDocuments(learnerId: string | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m23.issuedDocuments(s, learnerId),
    (c, signal) =>
      c.get("/issued-documents", IssuedDocumentPage, { ...all, learnerId }, { signal }),
    true,
    undefined,
    { keepPrevious: true },
  );
}

export function useRevokeIssuedDocument(documentId: string) {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (input: IssuedDocumentRevokeInput) => {
      if (!navigator.onLine) throw new Error("offline");
      return client.send(
        "POST",
        `/issued-documents/${encodeURIComponent(documentId)}/revoke`,
        input,
        IssuedDocumentSchema,
      );
    },
    onSettled: async () => {
      if (session) {
        await qc.invalidateQueries({
          queryKey: queryKeys.m23.issuedDocuments(session, null).slice(0, -1),
        });
      }
    },
  });
}

export function useIssueCertificate() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CertificateInput) =>
      client.send("POST", "/issued-documents", input, IssuedDocumentSchema),
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({
        queryKey: queryKeys.m23.issuedDocuments(session, null).slice(0, -1),
      });
    },
  });
}

/** Fresh, authorised and audited each time; never cached on the device. */
export function useDocumentPrint() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (documentId: string) =>
      client.send("POST", "/issued-document-prints", { documentId }, DocumentPrintSchema),
    gcTime: 0,
  });
}

export function useIdCardPrint() {
  const { client } = useServices();
  return useMutation({
    mutationFn: (input: IdCardPrintInput) =>
      client.send("POST", "/id-card-prints", input, IdCardPrintSchema),
    gcTime: 0,
  });
}
