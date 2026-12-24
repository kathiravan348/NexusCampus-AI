import { LiftInputSchema } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { Input, Select } from "@nexus/ui-core";
import { useFamilyForm, value } from "./HouseholdDialog";

export function LiftDialog({ id }: { id: string }) {
  const t = useText();
  const { dialog, restricted } = useFamilyForm();
  if (!restricted) return null;
  return dialog(
    t("m14.write.lift"),
    (f) => {
      const result = LiftInputSchema.safeParse({
        proof: value(f, "proof"),
        pickupRight: value(f, "right"),
      });
      return result.success ? { kind: "lift", id, body: result.data } : null;
    },
    <>
      <Input label={t("m14.write.proof")} name="proof" required maxLength={500} />
      <Select
        label={t("m14.write.right")}
        name="right"
        options={[
          { value: "not_allowed", label: t("m14.pickupRight.notAllowed") },
          { value: "allowed", label: t("m14.pickupRight.allowed") },
        ]}
      />
    </>,
  );
}
