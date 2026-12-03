import { formatNumber, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { usePlaceHold } from "@nexus/services";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useBorrowerName } from "./BorrowerActivity";
import { CirculationActionButton } from "./CirculationActionButton";

/**
 * Place a hold for the viewer's own borrower profile on a record with no copy on the shelf (NEX-291). Shown only when
 * the viewer borrows (a learner or staff profile); the queue position appears after placing.
 */
export function HoldButton({ recordId }: { recordId: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const { own } = useBorrowerName();
  const place = usePlaceHold();
  const [position, setPosition] = useState<number | null>(null);
  const [borrowerProfileId] = [...own];

  if (!borrowerProfileId) return null;
  if (position !== null)
    return (
      <p role="status" className="text-body-sm text-text-primary">
        {t("m39.hold.placed", { position: formatNumber(position, safe) })}
      </p>
    );
  return (
    <CirculationActionButton
      label={t("m39.hold.place")}
      conflict="m39.hold.conflict"
      run={async () => {
        const hold = await place.mutateAsync({ input: { recordId, borrowerProfileId } });
        setPosition(hold.position);
      }}
    />
  );
}
