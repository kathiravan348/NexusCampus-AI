import { WalletSchema, type Wallet } from "@nexus/contracts";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useWallets } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { OpenWalletDialog, type OpenWalletNotice } from "./OpenWalletDialog";
import { WalletDetail } from "./WalletDetail";

export const card = "min-w-0 space-y-1 break-words rounded-lg border border-border-default p-3";

type WalletStatus = Wallet["status"];

const STATUS_TONE: Readonly<Record<WalletStatus, "success" | "warning" | "neutral">> = {
  active: "success",
  frozen: "warning",
  closed: "neutral",
};

/** Wallets list (M56, `m56.wallet.read`): choosing a wallet loads its ledger, top-ups and limit. */
export function WalletsTab() {
  const t = useText();
  const [status, setStatus] = useState<WalletStatus | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<OpenWalletNotice | null>(null);
  const walletsFilter = status === "" ? {} : { status };
  const paging = usePageState(JSON.stringify(walletsFilter));
  const wallets = useWallets({ ...walletsFilter, ...pageOf(paging) });
  const items = wallets.data?.items ?? [];
  const selectedWallet =
    selectedId !== null ? (items.find((item) => item.id === selectedId) ?? null) : null;

  const options = [
    { value: "", label: t("m56.filter.allStatuses") },
    ...WalletSchema.shape.status.options.map((value) => ({
      value,
      label: t(`m56.wallet.status.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m56.tab.wallets")}</h2>
        <OpenWalletDialog onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t("m56.wallet.opened", { count: notice.opened })}
            {notice.skipped > 0 && ` · ${t("m56.wallet.open.skipped", { count: notice.skipped })}`}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m56.filter.status")}
          options={options}
          value={status}
          onChange={(event) => setStatus(event.target.value as WalletStatus | "")}
        />
      </div>
      {!wallets.data ? (
        <TimeQueryState query={wallets} />
      ) : items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <div className="space-y-4">
          <ul aria-label={t("m56.tab.wallets")} className="grid gap-2 sm:grid-cols-2">
            {items.map((wallet) => (
              <WalletCard
                key={wallet.id}
                wallet={wallet}
                selected={wallet.id === selectedWallet?.id}
                onSelect={() => setSelectedId(wallet.id)}
              />
            ))}
          </ul>
          <Pager state={paging} data={wallets.data} loading={wallets.isPlaceholderData} />
          {selectedWallet !== null && (
            <WalletDetail key={selectedWallet.id} wallet={selectedWallet} />
          )}
        </div>
      )}
    </section>
  );
}

function WalletCard({
  wallet,
  selected,
  onSelect,
}: {
  readonly wallet: Wallet;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const holder = usePatientName(wallet.holderKind, wallet.holderRefId);
  const balance = formatMoney(wallet.balance, wallet.currency, safeLocale);
  const isLowBalance = wallet.lowBalanceAlert !== null && wallet.balance < wallet.lowBalanceAlert;

  return (
    <li className={card}>
      <h3>
        <button
          type="button"
          aria-pressed={selected}
          onClick={onSelect}
          className="min-h-11 w-full rounded-md text-start font-semibold text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
        >
          {holder}
        </button>
      </h3>
      <p className="text-body-sm font-medium text-text-primary">
        {t("m56.wallet.balance", { amount: balance })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge tone={STATUS_TONE[wallet.status]}>
          {t(`m56.wallet.status.${camel(wallet.status)}`)}
        </Badge>
        {isLowBalance && <Badge tone="warning">{t("m56.wallet.lowBalance")}</Badge>}
      </div>
    </li>
  );
}
