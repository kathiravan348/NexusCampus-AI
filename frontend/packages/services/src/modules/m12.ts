import {
  AdmissionOfferSchema,
  AdmissionSavedSchema,
  type ApplyInput,
  type DecisionInput,
  type PlacementInput,
  ApplicationSchema,
  EnquirySchema,
  PAGE_SIZE_MAX,
  WaitlistEntrySchema,
  pageSchema,
  type Enquiry,
  type EnquiryInput,
  type EnquiryStatus,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { useScopedQuery, useServices } from "../query";
import { useSession } from "../session";

const all = { pageSize: PAGE_SIZE_MAX };
const EnquiryPage = pageSchema(EnquirySchema);
const ApplicationPage = pageSchema(ApplicationSchema);
const AdmissionOfferPage = pageSchema(AdmissionOfferSchema);
const WaitlistEntryPage = pageSchema(WaitlistEntrySchema);

export function useEnquiries(status: EnquiryStatus | null = null) {
  return useScopedQuery(
    (s) => queryKeys.m12.enquiries(s, status),
    (c, signal) => c.get("/enquiries", EnquiryPage, { ...all, status }, { signal }),
  );
}

export function useApplications() {
  return useScopedQuery(queryKeys.m12.applications, (c, signal) =>
    c.get("/applications", ApplicationPage, all, { signal }),
  );
}

export function useAdmissionOffers() {
  return useScopedQuery(queryKeys.m12.admissionOffers, (c, signal) =>
    c.get("/admission-offers", AdmissionOfferPage, all, { signal }),
  );
}

export function useWaitlist() {
  return useScopedQuery(queryKeys.m12.waitlist, (c, signal) =>
    c.get("/waitlist", WaitlistEntryPage, all, { signal }),
  );
}

export function useAdmissionWrite() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (
      input: { id: string; body: DecisionInput | PlacementInput } | { body: ApplyInput },
    ) => {
      if (!navigator.onLine) throw new Error("Offline");
      const path =
        "id" in input
          ? "/applications/" +
            encodeURIComponent(input.id) +
            ("confirmed" in input.body ? "/placement" : "/decision")
          : "/applications";
      return client.send("POST", path, input.body, AdmissionSavedSchema);
    },
    onSuccess: async () => {
      if (!session) return;
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.m12.applications(session).slice(0, -1) }),
        qc.invalidateQueries({ queryKey: queryKeys.m02.people(session) }),
        qc.invalidateQueries({ queryKey: queryKeys.m13.learners(session).slice(0, -1) }),
      ]);
    },
  });
}

export function useCreateEnquiry() {
  const { client } = useServices();
  const { session } = useSession();
  const qc = useQueryClient();
  return useMutation<Enquiry, Error, EnquiryInput>({
    mutationFn: (body) => client.send("POST", "/enquiries", body, EnquirySchema),
    onSuccess: async () => {
      if (!session) return;
      await qc.invalidateQueries({ queryKey: queryKeys.m12.applications(session).slice(0, -1) });
    },
  });
}
