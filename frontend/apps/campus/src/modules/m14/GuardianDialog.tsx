import {
  GuardianInputSchema,
  GuardianEditSchema,
  type GuardianRelationshipView,
  type Person,
  type GuardianRelationshipKind,
  type PickupRight,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { Input, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { useFamilyForm, value } from "./HouseholdDialog";

interface Props {
  learnerPersonId: string;
  people: ReadonlyMap<string, Person>;
  row?: GuardianRelationshipView;
  end?: boolean;
  kinds: Readonly<Record<GuardianRelationshipKind, MessageKey>>;
  rights: Readonly<Record<PickupRight, MessageKey>>;
}
export function GuardianDialog({ learnerPersonId, people, row, kinds, rights, end }: Props) {
  const t = useText();
  const { dialog, restricted, error, open } = useFamilyForm();
  const today = todayIn(useRuntime().timeZone);
  const [id, setId] = useState("");
  const [right, setRight] = useState<string>(row?.pickupRight ?? "not_allowed");
  const locked = row?.pickupRight === "court_restricted";
  if ((locked && !restricted) || (row?.effectiveTo && row.effectiveTo < today)) return null;
  return dialog(
    end ? t("m14.write.end") : row ? t("common.edit") : t("m14.write.guardian"),
    (f) => {
      const effectiveTo = value(f, "last") || null;
      const fields =
        end && row
          ? {
              kind: row.kind,
              parentalResponsibility: row.parentalResponsibility,
              livesWithLearner: row.livesWithLearner,
              contactPriority: row.contactPriority,
              pickupRight: row.pickupRight,
              courtOrderNote: row.courtOrderNote,
              effectiveFrom: row.effectiveFrom,
              effectiveTo,
            }
          : {
              kind: value(f, "kind"),
              parentalResponsibility: f.has("responsible"),
              livesWithLearner: f.has("lives"),
              contactPriority: Number(value(f, "priority")),
              pickupRight: right,
              courtOrderNote: value(f, "note") || null,
              effectiveFrom: value(f, "first"),
              effectiveTo,
            };
      if (row) {
        const result = GuardianEditSchema.safeParse(fields);
        return result.success
          ? { kind: "guardian-relationships", id: row.id, body: result.data }
          : null;
      }
      const parsed = GuardianInputSchema.safeParse({
        ...fields,
        learnerPersonId,
        guardianPersonId: id || null,
        newGuardian: id
          ? null
          : {
              legalName: value(f, "name"),
              phone: value(f, "phone") || null,
              email: value(f, "email") || null,
              confirmedDistinct: f.has("confirm"),
            },
      });
      return parsed.success ? { kind: "guardian-relationships", body: parsed.data } : null;
    },
    open && (
      <>
        {!row && (
          <>
            <Select
              label={t("m14.write.person")}
              value={id}
              onChange={(e) => setId(e.target.value)}
              options={[
                { value: "", label: t("m14.write.new") },
                ...Array.from(people.values())
                  .filter(
                    (p) => !p.isMinor && p.id !== learnerPersonId && p.retentionState === "active",
                  )
                  .map((p) => ({
                    value: p.id,
                    label: [p.legalName, p.phone, p.email].filter(Boolean).join(" · "),
                  })),
              ]}
            />
            {!id && (
              <>
                <Input label={t("m13.write.name")} name="name" required />
                <Input label={t("m14.write.phone")} name="phone" type="tel" />
                <Input label={t("m14.write.email")} name="email" type="email" />
                {error === "m14.write.match" && (
                  <label className="flex gap-2">
                    <input type="checkbox" name="confirm" required />
                    {t("m14.write.distinct")}
                  </label>
                )}
              </>
            )}
          </>
        )}
        {!end && (
          <>
            <Select
              label={t("m14.write.relation")}
              name="kind"
              defaultValue={row?.kind ?? "parent"}
              options={Object.entries(kinds).map(([value, k]) => ({ value, label: t(k) }))}
            />
            <Input
              label={t("m14.write.priority")}
              name="priority"
              type="number"
              min={1}
              max={10}
              defaultValue={row?.contactPriority ?? 1}
              required
            />
            <label className="flex gap-2">
              <input
                type="checkbox"
                name="responsible"
                defaultChecked={row?.parentalResponsibility}
              />
              {t("m14.guardians.parentalResponsibility")}
            </label>
            <label className="flex gap-2">
              <input type="checkbox" name="lives" defaultChecked={row?.livesWithLearner} />
              {t("m14.guardians.livesWithLearner")}
            </label>
            <Select
              label={t("m14.write.right")}
              value={right}
              disabled={locked}
              onChange={(e) => setRight(e.target.value)}
              options={Object.entries(rights)
                .filter(([k]) => restricted || k !== "court_restricted")
                .map(([value, k]) => ({ value, label: t(k) }))}
            />
            {right === "court_restricted" && (
              <Input
                required
                label={t("m14.guardians.courtNoteLabel")}
                name="note"
                defaultValue={row?.courtOrderNote ?? ""}
                maxLength={500}
              />
            )}
            <Input
              label={t("m14.write.first")}
              name="first"
              type="date"
              required
              defaultValue={row?.effectiveFrom ?? today}
            />
          </>
        )}
        <Input
          label={t("m14.write.last")}
          name="last"
          type="date"
          required={end === true}
          defaultValue={end ? today : (row?.effectiveTo ?? "")}
        />
      </>
    ),
  );
}
