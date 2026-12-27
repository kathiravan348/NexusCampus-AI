import type { GuardianRelationshipView } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  personName,
  useAuthorisedPickups,
  useGuardianRelationships,
  usePeopleByIds,
} from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";

/** The people who may collect this learner today. */
export function CollectorSelect({
  learnerPersonId,
  collectorKind,
  value,
  error,
  onChange,
}: {
  readonly learnerPersonId: string;
  readonly collectorKind: "guardian" | "authorised_person";
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const { timeZone } = useRuntime();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  const guardians = useGuardianRelationships(learnerPersonId);
  const pickups = useAuthorisedPickups(learnerPersonId);
  const { byId: people } = usePeopleByIds(
    (guardians.data?.items ?? []).map((row) => row.guardianPersonId),
  );
  const nameOf = (row: GuardianRelationshipView) => {
    const person = people.get(row.guardianPersonId);
    return person ? personName(person) : t(`m14.relationshipKind.${camel(row.kind)}`);
  };

  const options =
    collectorKind === "guardian"
      ? (guardians.data?.items ?? [])
          .filter(
            (row) =>
              row.learnerPersonId === learnerPersonId &&
              row.pickupRight === "allowed" &&
              row.effectiveFrom <= today &&
              (row.effectiveTo === null || row.effectiveTo >= today),
          )
          .map((row) => ({
            value: row.guardianPersonId,
            label: nameOf(row),
          }))
      : (pickups.data?.items ?? [])
          .filter(
            (row) =>
              row.learnerPersonId === learnerPersonId &&
              row.validFrom <= today &&
              (row.validTo === null || row.validTo >= today),
          )
          .map((row) => ({
            value: row.id,
            label: `${row.name} (${row.relationshipLabel})`,
          }));

  return (
    <Select
      label={t("m85.reunification.release.collector")}
      placeholder={t("m85.reunification.release.collectorPlaceholder")}
      options={options}
      value={value}
      required
      className="min-h-11"
      onChange={(e) => onChange(e.target.value)}
      {...(error ? { error: t(error) } : {})}
    />
  );
}
