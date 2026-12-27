import type { CampusCard } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useCampusCardsEnding } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { usePatientName } from "../m61/usePatientName";

const LENGTH = 4;

/**
 * Narrows the cards of a form by the last 4 digits (NEX-923). With a connection the server looks through all cards;
 * without one only those on this device can be searched.
 */
export function useCardDigits(kept: readonly CampusCard[], status?: CampusCard["status"]) {
  const online = useOnline();
  const [digits, setDigits] = useState("");
  const answer = useCampusCardsEnding(digits, status, online);
  const found = digits.length === LENGTH && online ? answer.data : undefined;
  const cards =
    digits === ""
      ? kept
      : (found?.items ?? kept.filter((card) => card.cardNumberLast4.startsWith(digits)));
  return {
    digits,
    setDigits,
    cards,
    /** The only card that fits, once the server has looked through all of them. */
    only: found?.total === 1 ? (found.items[0] ?? null) : null,
    none: digits.length === LENGTH && cards.length === 0 && (!online || found !== undefined),
    failed: online && answer.isError,
    /** Few enough to ask for the names of the holders. */
    named: digits.length === LENGTH,
  };
}

export function CardDigitsInput({
  search,
  onChange,
}: {
  readonly search: ReturnType<typeof useCardDigits>;
  /** The card chosen before no longer counts. */
  readonly onChange: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const problem = search.failed
    ? t("common.find.failed")
    : search.none
      ? t("m56.card.find.none")
      : undefined;
  return (
    <Input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={LENGTH}
      label={t("m56.card.find.label")}
      description={t(online ? "m56.card.find.help" : "m56.card.find.offline")}
      value={search.digits}
      className="min-h-11"
      onChange={(event) => {
        search.setDigits(event.target.value.replace(/\D/g, ""));
        onChange();
      }}
      {...(problem ? { error: problem } : {})}
    />
  );
}

/** A found card with the name of its holder: two people can have the same last 4 digits. */
export function NamedCardOption({ card }: { readonly card: CampusCard }) {
  const t = useText();
  const name = usePatientName(card.holderKind, card.holderRefId);
  return (
    <option value={card.id}>
      {t("m56.card.find.option", { last4: card.cardNumberLast4, name })}
    </option>
  );
}
