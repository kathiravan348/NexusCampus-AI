import { PAGE_SIZE_MAX, Trust, pageSchema } from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Parser } from "../client";
import { useControlQuery } from "./hooks";
import { useControlServices } from "./provider";

/** The public trust centre, read with `ctl.trust.read` and kept with `ctl.trust.manage` (P14, D269). */
const PATH = {
  status: "/public-trust/status",
  incidents: "/public-trust/incidents",
  certificates: "/public-trust/certificates",
} as const;
const ALL = { pageSize: PAGE_SIZE_MAX } as const;
const IncidentPage = pageSchema(Trust.StatusIncidentSchema);
const CertificatePage = pageSchema(Trust.CertificationSchema);

export const usePublicStatus = () => useControlQuery(PATH.status, Trust.ServiceStatusSchema);
export const usePublicIncidents = () => useControlQuery(PATH.incidents, IncidentPage, ALL);
export const usePublicCertificates = () => useControlQuery(PATH.certificates, CertificatePage, ALL);

function usePublicWrite<V, T>(
  list: string,
  schema: Parser<T>,
  request: (value: V) => { method: "POST" | "PATCH"; path: string; body: unknown },
) {
  const { client, staffId } = useControlServices();
  const qc = useQueryClient();
  return useMutation<T, Error, V>({
    mutationFn: (value) => {
      const { method, path, body } = request(value);
      return client.send(method, path, body, schema);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["control", staffId, list] }),
  });
}

export function useSetServiceState() {
  return usePublicWrite(
    PATH.status,
    Trust.ServiceStatusSchema,
    ({ code, input }: { readonly code: string; readonly input: Trust.ServiceStateInput }) => ({
      method: "PATCH",
      path: `/public-trust/components/${encodeURIComponent(code)}`,
      body: input,
    }),
  );
}

export function useReportPublicIncident() {
  return usePublicWrite(
    PATH.incidents,
    Trust.StatusIncidentSchema,
    (body: Trust.StatusIncidentInput) => ({ method: "POST", path: PATH.incidents, body }),
  );
}

/** Adds an update; published ones never change. */
export function useAddIncidentUpdate() {
  return usePublicWrite(
    PATH.incidents,
    Trust.StatusIncidentSchema,
    ({ id, input }: { readonly id: string; readonly input: Trust.StatusIncidentUpdateInput }) => ({
      method: "POST",
      path: `${PATH.incidents}/${encodeURIComponent(id)}/updates`,
      body: input,
    }),
  );
}

/** Adds a certificate, or changes the one with `id`. */
export function useSavePublicCertificate() {
  return usePublicWrite(
    PATH.certificates,
    Trust.CertificationSchema,
    ({ id, input }: { readonly id: string | null; readonly input: Trust.CertificationInput }) =>
      id === null
        ? { method: "POST", path: PATH.certificates, body: input }
        : {
            method: "PATCH",
            path: `${PATH.certificates}/${encodeURIComponent(id)}`,
            body: input,
          },
  );
}
