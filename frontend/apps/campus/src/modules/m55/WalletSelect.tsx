import { useText, type MessageKey } from "@nexus/i18n";
import { useNamesOfLearners, useStaffProfileNames, useWallets } from "@nexus/services";
import { Select } from "@nexus/ui-core";
import { useEffect } from "react";
import { CardDigitsInput, useWalletDigits } from "../m56/CardDigits";

/** The wallet that pays: picked from the list, or found by the last 4 digits of the holder's card (NEX-924). */
export function WalletSelect({
  value,
  error,
  onChange,
}: {
  readonly value: string;
  readonly error: MessageKey | undefined;
  readonly onChange: (next: string) => void;
}) {
  const t = useText();
  const kept = useWallets({ status: "active" });
  const search = useWalletDigits(kept.data?.items ?? []);
  const { names } = useNamesOfLearners(
    search.wallets.filter((w) => w.holderKind !== "staff").map((w) => w.holderRefId),
    true,
    "roleProfileIds",
  );
  const staffName = useStaffProfileNames();

  const only = search.only?.id;
  useEffect(() => {
    if (only) onChange(only);
  }, [only, onChange]);

  const nameOf = (w: (typeof search.wallets)[number]) =>
    w.holderKind === "staff"
      ? // Staff names are asked for one by one, so only for the few that were found.
        ((search.named ? staffName(w.holderRefId) : undefined) ?? t("m61.patient.staff"))
      : (names.get(w.holderRefId) ?? t("m61.patient.learner"));

  return (
    <>
      <CardDigitsInput
        search={search}
        noneText="m55.till.walletNotFound"
        onChange={() => onChange("")}
      />
      <Select
        label={t("m55.till.wallet")}
        placeholder={t("m55.till.walletPlaceholder")}
        options={search.wallets.map((w) => ({
          value: w.id,
          label: search.named
            ? t("m56.card.find.option", { last4: search.digits, name: nameOf(w) })
            : nameOf(w),
        }))}
        value={value}
        required
        className="min-h-11"
        onChange={(event) => onChange(event.target.value)}
        {...(error ? { error: t(error) } : {})}
      />
    </>
  );
}
