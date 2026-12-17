import type { PatientKind } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useLearners, usePeople } from "@nexus/services";
import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";

const EMPTY = new Map<string, string>();
const PatientNamesContext = createContext<ReadonlyMap<string, string>>(EMPTY);

/** Fetches learner names only when mounted for a viewer who holds `m13.learner.read`. */
export function LearnerNamesProvider({ children }: { readonly children: ReactNode }) {
  const learners = useLearners();
  const people = usePeople();
  const names = useMemo(() => {
    const byPerson = new Map<string, string>();
    for (const p of people.data?.items ?? []) {
      byPerson.set(p.id, p.preferredName ?? p.legalName);
    }
    const map = new Map<string, string>();
    for (const learner of learners.data?.items ?? []) {
      const name = byPerson.get(learner.personId);
      if (name) {
        map.set(learner.id, name);
        map.set(learner.roleProfileId, name);
      }
    }
    return map;
  }, [learners.data, people.data]);

  return createElement(PatientNamesContext.Provider, { value: names }, children);
}

/** Resolves a patient label without ever rendering a raw id (M61, V-7). */
export function usePatientName(kind: PatientKind, refId: string): string {
  const t = useText();
  const names = useContext(PatientNamesContext);
  if (kind === "staff") return t("m61.patient.staff");
  return names.get(refId) ?? t("m61.patient.learner");
}
