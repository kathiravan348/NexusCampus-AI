import { PickupInputSchema, PickupEndSchema, type AuthorisedPickup } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { Input } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { todayIn } from "../m02/accessShared";
import { useFamilyForm, value } from "./HouseholdDialog";

export function PickupDialog({
  learnerPersonId,
  row,
}: {
  learnerPersonId: string;
  row?: AuthorisedPickup;
}) {
  const t = useText();
  const { dialog } = useFamilyForm();
  const today = todayIn(useRuntime().timeZone);
  if (row?.validTo && row.validTo < today) return null;
  return dialog(
    row ? t("m14.write.end") : t("m14.write.pickup"),
    (f) => {
      const validTo = value(f, "last") || null;
      if (row) {
        const parsed = PickupEndSchema.safeParse({ validTo });
        return parsed.success
          ? { kind: "authorised-pickups", id: row.id, body: parsed.data }
          : null;
      }
      const result = PickupInputSchema.safeParse({
        learnerPersonId,
        name: value(f, "name"),
        phone: value(f, "phone"),
        relationshipLabel: value(f, "relation"),
        validFrom: value(f, "first"),
        validTo,
      });
      return result.success ? { kind: "authorised-pickups", body: result.data } : null;
    },
    <>
      {!row && (
        <>
          <Input label={t("m13.write.name")} name="name" required />
          <Input label={t("m14.write.phone")} type="tel" name="phone" required />
          <Input label={t("m14.write.relation")} name="relation" required maxLength={60} />
          <Input
            label={t("m14.write.first")}
            name="first"
            type="date"
            required
            defaultValue={today}
          />
        </>
      )}
      <Input
        label={t("m14.write.last")}
        name="last"
        type="date"
        required={!!row}
        min={row?.validFrom}
        max={row?.validTo ?? undefined}
        defaultValue={row ? today : ""}
      />
    </>,
  );
}
