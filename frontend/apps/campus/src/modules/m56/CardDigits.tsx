import type { CampusCard, Wallet } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCampusCards, useCampusCardsEnding, useWalletsEnding } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { usePatientName } from "../m61/usePatientName";

const LENGTH = 4;

interface Answer<T> {
  readonly data: { readonly items: readonly T[]; readonly total: number } | undefined;
  readonly isError: boolean;
}

/** With a connection the answer of the server counts; without one, the rows on this device that fit. */
function narrowed<T>(
  digits: string,
  online: boolean,
  answer: Answer<T>,
  kept: readonly T[],
  fits: (row: T) => boolean,
) {
  const complete = digits.length === LENGTH;
  const found = complete && online ? answer.data : undefined;
  const rows = digits === "" ? kept : (found?.items ?? kept.filter(fits));
  return {
    rows,
    /** The only row that fits, once the server has looked through all of them. */
    only: found?.total === 1 ? (found.items[0] ?? null) : null,
    none: complete && rows.length === 0 && (!online || found !== undefined),
    failed: online && answer.isError,
    /** Few enough to ask for the names of the holders. */
    named: complete,
  };
}

/** Narrows the cards of a form by the last 4 digits (NEX-923). */
export function useCardDigits(kept: readonly CampusCard[], status?: CampusCard["status"]) {
  const online = useOnline();
  const [digits, setDigits] = useState("");
  const answer = useCampusCardsEnding(digits, status, online);
  const { rows, ...search } = narrowed(digits, online, answer, kept, (card) =>
    card.cardNumberLast4.startsWith(digits),
  );
  return { digits, setDigits, cards: rows, ...search };
}

const holderOf = (row: Pick<CampusCard, "holderKind" | "holderRefId">) =>
  `${row.holderKind}:${row.holderRefId}`;

/** Narrows the active wallets of a form by the last 4 digits of the holder's active card (NEX-924). */
export function useWalletDigits(kept: readonly Wallet[]) {
  const online = useOnline();
  const [digits, setDigits] = useState("");
  const answer = useWalletsEnding(digits, "active", online);
  const cards = useCampusCards({ status: "active" }).data;
  const holders = useMemo(
    () =>
      new Set(
        (cards?.items ?? [])
          .filter((card) => card.cardNumberLast4.startsWith(digits))
          .map(holderOf),
      ),
    [cards, digits],
  );
  const { rows, ...search } = narrowed(digits, online, answer, kept, (wallet) =>
    holders.has(holderOf(wallet)),
  );
  return { digits, setDigits, wallets: rows, ...search };
}

export function CardDigitsInput({
  search,
  noneText = "m56.card.find.none",
  onChange,
}: {
  readonly search: Pick<
    ReturnType<typeof useCardDigits>,
    "digits" | "setDigits" | "none" | "failed"
  >;
  readonly noneText?: MessageKey;
  /** What was chosen before no longer counts. */
  readonly onChange: () => void;
}) {
  const t = useText();
  const online = useOnline();
  const problem = search.failed ? t("common.find.failed") : search.none ? t(noneText) : undefined;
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
