import type { PatientKind } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import {
  personName,
  useNamesOfLearners,
  useStaffProfileNames,
  type LearnerNames,
} from "@nexus/services";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

interface PatientNames {
  readonly names: ReadonlyMap<string, string>;
  /** Tells the provider that a row shows this learner or learner profile. */
  readonly want: (refId: string) => void;
}

const PatientNamesContext = createContext<PatientNames>({ names: new Map(), want: () => {} });

function addNames(names: Map<string, string>, { learners, people }: LearnerNames) {
  for (const learner of learners.values()) {
    const person = people.get(learner.personId);
    if (!person) continue;
    names.set(learner.id, personName(person));
    names.set(learner.roleProfileId, personName(person));
  }
}

/**
 * Loads the names of the learners whom the rows below show, for a viewer who holds `m13.learner.read`. Rows name a
 * learner by the learner's id or by that of the learner profile, so both are asked for.
 */
export function LearnerNamesProvider({ children }: { readonly children: ReactNode }) {
  const [wanted, setWanted] = useState<ReadonlySet<string>>(new Set());
  const want = useCallback(
    (refId: string) => setWanted((now) => (now.has(refId) ? now : new Set(now).add(refId))),
    [],
  );
  const byLearner = useNamesOfLearners([...wanted]);
  const byProfile = useNamesOfLearners([...wanted], true, "roleProfileIds");
  const names = useMemo(() => {
    const found = new Map<string, string>();
    addNames(found, byLearner);
    addNames(found, byProfile);
    return found;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the maps change, the objects around them always do
  }, [byLearner.learners, byLearner.people, byProfile.learners, byProfile.people]);
  const value = useMemo(() => ({ names, want }), [names, want]);
  return createElement(PatientNamesContext.Provider, { value }, children);
}

/** Resolves a patient label without ever rendering a raw id (M61, V-7). */
export function usePatientName(kind: PatientKind, refId: string): string {
  const t = useText();
  const { names, want } = useContext(PatientNamesContext);
  const staffName = useStaffProfileNames();
  const learner = kind === "learner" && refId !== "";
  useEffect(() => {
    if (learner) want(refId);
  }, [learner, refId, want]);
  if (kind === "staff") return staffName(refId) ?? t("m61.patient.staff");
  return names.get(refId) ?? t("m61.patient.learner");
}

/** Asks for names before they are shown, for a list that must also open without a network. */
export function useLearnerNamesReady(refIds: readonly string[]) {
  const { want } = useContext(PatientNamesContext);
  const joined = refIds.join(",");
  useEffect(() => {
    if (joined !== "") joined.split(",").forEach(want);
  }, [joined, want]);
}
