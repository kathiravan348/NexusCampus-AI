import { FileLinkSchema, Trust, PAGE_SIZE_MAX, pageSchema } from "@nexus/contracts";
import { useMutation, useQuery, type QueryKey } from "@tanstack/react-query";
import type { Parser } from "../client";
import { API_BASE } from "../config";
import { queryKeys } from "../keys";
import { NO_PERSIST, useScopedQuery } from "../query";

const IncidentPage = pageSchema(Trust.StatusIncidentSchema);
const CertificationPage = pageSchema(Trust.CertificationSchema);
const SubProcessorPage = pageSchema(Trust.SubProcessorSchema);
const all = { pageSize: String(PAGE_SIZE_MAX) };

function fetchPublicTrust(
  path: string,
  query: Readonly<Record<string, string>>,
  signal: AbortSignal,
) {
  const url = new URL(`${API_BASE}/trust/${path}`, window.location.origin);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return fetch(url, { credentials: "omit", signal });
}

/** Public trust pages: no sign-in, and no cookie or identity is sent (D240). */
function usePublicTrust<T>(
  queryKey: QueryKey,
  path: string,
  schema: Parser<T>,
  query: Readonly<Record<string, string>> = {},
) {
  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const response = await fetchPublicTrust(path, query, signal);
      if (!response.ok) throw new Error(`Trust centre request failed (${response.status})`);
      return schema.parse(await response.json());
    },
  });
}

/** `null`: this installation has not received a status from the platform yet. */
export function useServiceStatus() {
  return useQuery({
    queryKey: queryKeys.m82.status(),
    queryFn: async ({ signal }) => {
      const response = await fetchPublicTrust("status", {}, signal);
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`Trust centre request failed (${response.status})`);
      return Trust.ServiceStatusSchema.parse(await response.json());
    },
  });
}

export function useStatusIncidents(filters: { readonly status?: Trust.StatusIncidentState } = {}) {
  return usePublicTrust(queryKeys.m82.incidents(filters), "incidents", IncidentPage, {
    ...all,
    ...filters,
  });
}

export function useCertifications() {
  return usePublicTrust(queryKeys.m82.certifications(), "certifications", CertificationPage, all);
}

export function useSubProcessors() {
  return usePublicTrust(queryKeys.m82.subProcessors(), "sub-processors", SubProcessorPage, all);
}

/** A short-lived link to a public report; never kept (D269). */
export function useTrustReportLink() {
  return useMutation({
    gcTime: 0,
    meta: NO_PERSIST,
    mutationFn: async (id: string) => {
      const response = await fetch(
        new URL(
          `${API_BASE}/trust/certifications/${encodeURIComponent(id)}/report`,
          window.location.origin,
        ),
        { credentials: "omit" },
      );
      if (!response.ok) throw new Error(`Trust centre request failed (${response.status})`);
      return FileLinkSchema.parse(await response.json());
    },
  });
}

/** The signed-in admin's own tenant only; never kept on the device. */
export function useResidencyReport(enabled = true) {
  return useScopedQuery(
    (s) => queryKeys.m82.residencyReport(s),
    (c, signal) =>
      c.get("/trust/residency-report", Trust.DataResidencyReportSchema, undefined, { signal }),
    enabled,
    NO_PERSIST,
  );
}
