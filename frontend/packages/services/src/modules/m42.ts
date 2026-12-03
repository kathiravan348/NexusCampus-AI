import {
  DegreeAuditSchema,
  ElectiveRegistrationSchema,
  PAGE_SIZE_MAX,
  PathAdviceSchema,
  ProgramRequirementSchema,
  RegistrationWindowSchema,
  ThesisSchema,
  pageSchema,
  type RegistrationDecisionInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../keys";
import { idempotencyHeaders } from "../mutation";
import { useScopedQuery, useServices } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const ProgramRequirementPage = pageSchema(ProgramRequirementSchema);
const RegistrationWindowPage = pageSchema(RegistrationWindowSchema);
const ElectiveRegistrationPage = pageSchema(ElectiveRegistrationSchema);
const DegreeAuditPage = pageSchema(DegreeAuditSchema);
const ThesisPage = pageSchema(ThesisSchema);
const PathAdvicePage = pageSchema(PathAdviceSchema);

export function useProgramRequirements() {
  return useScopedQuery(
    (s) => queryKeys.m42.programRequirements(s),
    (c, signal) => c.get("/program-requirements", ProgramRequirementPage, all, { signal }),
  );
}

export function useRegistrationWindows() {
  return useScopedQuery(
    (s) => queryKeys.m42.registrationWindows(s),
    (c, signal) => c.get("/registration-windows", RegistrationWindowPage, all, { signal }),
  );
}

export function useElectiveRegistrations(
  learnerId: string | null = null,
  windowId: string | null = null,
) {
  const query = {
    ...all,
    ...(learnerId !== null ? { learnerId } : {}),
    ...(windowId !== null ? { windowId } : {}),
  };
  return useScopedQuery(
    (s) => queryKeys.m42.electiveRegistrations(s, learnerId, windowId),
    (c, signal) => c.get("/elective-registrations", ElectiveRegistrationPage, query, { signal }),
  );
}

export function useDegreeAudits(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m42.degreeAudits(s, learnerId),
    (c, signal) => c.get("/degree-audits", DegreeAuditPage, query, { signal }),
  );
}

export function useTheses(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m42.theses(s, learnerId),
    (c, signal) => c.get("/theses", ThesisPage, query, { signal }),
  );
}

export function usePathAdvice(learnerId: string | null = null) {
  const query = learnerId === null ? all : { ...all, learnerId };
  return useScopedQuery(
    (s) => queryKeys.m42.pathAdvice(s, learnerId),
    (c, signal) => c.get("/path-advice", PathAdvicePage, query, { signal }),
  );
}

/** Registrar writes (NEX-292, D109): online only, a new `Idempotency-Key` per call. */
function useM42Write<Input, Result>(
  send: (
    client: ReturnType<typeof useServices>["client"],
    input: Input,
    options: { headers: ReturnType<typeof idempotencyHeaders> },
  ) => Promise<Result>,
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
      await Promise.all([
        qc.invalidateQueries({
          queryKey: queryKeys.m42.electiveRegistrations(scope, null, null).slice(0, -2),
        }),
        qc.invalidateQueries({ queryKey: queryKeys.m42.pathAdvice(scope, null).slice(0, -1) }),
      ]);
      return result;
    },
  });
}

export function useDecideRegistration() {
  return useM42Write(
    (
      client,
      { registrationId, input }: { registrationId: string; input: RegistrationDecisionInput },
      options,
    ) =>
      client.send(
        "POST",
        `/elective-registrations/${encodeURIComponent(registrationId)}/decision`,
        input,
        ElectiveRegistrationSchema,
        options,
      ),
  );
}

export function useReviewPathAdvice() {
  return useM42Write((client, { adviceId }: { adviceId: string }, options) =>
    client.send(
      "POST",
      `/path-advice/${encodeURIComponent(adviceId)}/review`,
      undefined,
      PathAdviceSchema,
      options,
    ),
  );
}
