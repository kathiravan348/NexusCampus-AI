import {
  WalletEntryKindSchema,
  type SpendingLimit,
  type TopUp,
  type TopUpStatus,
  type Wallet,
  type WalletEntry,
  type WalletEntryKind,
  type WalletSourceModule,
} from "@nexus/contracts";
import {
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { ApiRequestError, useSpendingLimit, useTopUps, useWalletEntries } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useM56Permission } from "./actionError";
import { SpendingLimitDialog } from "./SpendingLimitDialog";
import { TopUpDialog } from "./TopUpDialog";
import { WalletActions } from "./WalletActions";
import { card } from "./WalletsTab";

const ENTRY_TONE: Readonly<Record<WalletEntryKind, "success" | "neutral" | "warning" | "info">> = {
  top_up: "success",
  purchase: "neutral",
  refund: "success",
  reversal: "warning",
  adjustment: "info",
  transfer_in: "success",
  transfer_out: "neutral",
};

const TOP_UP_TONE: Readonly<Record<TopUpStatus, "info" | "success" | "danger" | "warning">> = {
  pending: "info",
  succeeded: "success",
  failed: "danger",
  refunded: "warning",
};

const SOURCE_KEY: Readonly<Partial<Record<WalletSourceModule, "canteen" | "store" | "trip">>> = {
  M54: "canteen",
  M55: "store",
  M66: "trip",
};

/** Selected wallet details (M56): ledger entries, top-ups and spending limit. */
export function WalletDetail({ wallet }: { readonly wallet: Wallet }) {
  const t = useText();
  const online = useOnline();
  const [kind, setKind] = useState<WalletEntryKind | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const canTopUp = useM56Permission("m56.wallet.topup");
  const canSetLimit = useM56Permission("m56.limit.set") && wallet.holderKind === "learner";
  const canManage = useM56Permission("m56.wallet.manage");
  const hasActions = canTopUp || canSetLimit || canManage;

  const entriesFilter = kind === "" ? {} : { kind };
  const paging = usePageState(JSON.stringify(entriesFilter));
  const entries = useWalletEntries(wallet.id, { ...entriesFilter, ...pageOf(paging) });
  const allEntries = useWalletEntries(wallet.id, {});
  const topUpsPaging = usePageState(wallet.id);
  const topUps = useTopUps(wallet.id, pageOf(topUpsPaging));
  const spendingLimit = useSpendingLimit(wallet.id);

  const kindOptions = [
    { value: "", label: t("m56.filter.allKinds") },
    ...WalletEntryKindSchema.options.map((value) => ({
      value,
      label: t(`m56.entry.kind.${camel(value)}`),
    })),
  ];

  const isLimitMissing =
    spendingLimit.isError &&
    spendingLimit.error instanceof ApiRequestError &&
    spendingLimit.error.status === 404;

  return (
    <section aria-label={t("m56.detail.heading")} className="space-y-6">
      {hasActions && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <TopUpDialog wallet={wallet} onNotice={setNotice} />
            <SpendingLimitDialog
              wallet={wallet}
              currentLimit={spendingLimit.data ?? null}
              onNotice={setNotice}
            />
            <WalletActions
              wallet={wallet}
              entries={allEntries.data?.items ?? []}
              onNotice={setNotice}
            />
          </div>
          {!online && <p className="text-body-sm text-text-secondary">{t("m56.action.offline")}</p>}
        </div>
      )}
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="space-y-2">
        <h3 className="text-body font-semibold text-text-primary">
          {t("m56.detail.spendingLimit")}
        </h3>
        {isLimitMissing ? (
          <p className="text-body-sm text-text-secondary">{t("m56.limit.noneSet")}</p>
        ) : !spendingLimit.data ? (
          <TimeQueryState query={spendingLimit} />
        ) : (
          <SpendingLimitCard limit={spendingLimit.data} />
        )}
      </div>

      <div className="space-y-3">
        <h3 className="text-body font-semibold text-text-primary">{t("m56.detail.ledger")}</h3>
        <div className="max-w-xs">
          <Select
            label={t("m56.filter.kind")}
            options={kindOptions}
            value={kind}
            onChange={(event) => setKind(event.target.value as WalletEntryKind | "")}
          />
        </div>
        {!entries.data ? (
          <TimeQueryState query={entries} />
        ) : entries.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m56.detail.ledger")} className="space-y-2">
            {entries.data.items.map((entry) => (
              <LedgerRow key={entry.id} entry={entry} />
            ))}
          </ul>
        )}
        <Pager state={paging} data={entries.data} loading={entries.isPlaceholderData} />
      </div>

      <div className="space-y-2">
        <h3 className="text-body font-semibold text-text-primary">{t("m56.detail.topUps")}</h3>
        {!topUps.data ? (
          <TimeQueryState query={topUps} />
        ) : topUps.data.items.length === 0 ? (
          <EmptyState title={t("common.empty")} />
        ) : (
          <ul aria-label={t("m56.detail.topUps")} className="space-y-2">
            {topUps.data.items.map((topUp) => (
              <TopUpRow key={topUp.id} topUp={topUp} />
            ))}
          </ul>
        )}
        <Pager state={topUpsPaging} data={topUps.data} loading={topUps.isPlaceholderData} />
      </div>
    </section>
  );
}

function SpendingLimitCard({ limit }: { readonly limit: SpendingLimit }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const daily =
    limit.dailyLimit !== null
      ? formatMoney(limit.dailyLimit, limit.currency, safeLocale)
      : t("m56.limit.noLimit");
  const weekly =
    limit.weeklyLimit !== null
      ? formatMoney(limit.weeklyLimit, limit.currency, safeLocale)
      : t("m56.limit.noLimit");

  return (
    <div className={card}>
      <p className="text-body-sm text-text-primary">{t("m56.limit.daily", { amount: daily })}</p>
      <p className="text-body-sm text-text-primary">{t("m56.limit.weekly", { amount: weekly })}</p>
      <div className="space-y-1 pt-1">
        <p className="text-body-sm text-text-secondary">{t("m56.limit.blockedCategories")}</p>
        {limit.blockedCategories.length === 0 ? (
          <p className="text-body-sm text-text-secondary">{t("m56.limit.noBlocked")}</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {limit.blockedCategories.map((category) => (
              <Badge key={category} tone="warning">
                {t(`m56.limit.category.${camel(category)}`)}
              </Badge>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function LedgerRow({ entry }: { readonly entry: WalletEntry }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const absAmount = formatMoney(Math.abs(entry.amount), entry.currency, safeLocale);
  const signedAmount =
    entry.amount > 0
      ? t("m56.entry.credit", { amount: absAmount })
      : t("m56.entry.debit", { amount: absAmount });
  const balanceAfter = formatMoney(entry.balanceAfter, entry.currency, safeLocale);
  const sourceKey = entry.sourceModule !== null ? SOURCE_KEY[entry.sourceModule] : undefined;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm text-text-secondary">
          {formatDateTime(entry.at, { locale: safeLocale, timeZone })}
        </p>
        <Badge tone={ENTRY_TONE[entry.kind]}>{t(`m56.entry.kind.${camel(entry.kind)}`)}</Badge>
      </div>
      <p className="text-body-sm font-semibold text-text-primary">{signedAmount}</p>
      <p className="text-body-sm text-text-secondary">
        {t("m56.entry.balanceAfter", { amount: balanceAfter })}
      </p>
      {sourceKey && (
        <p className="text-body-sm text-text-secondary">{t(`m56.entry.source.${sourceKey}`)}</p>
      )}
      {entry.kind === "reversal" && (
        <p className="text-body-sm text-text-secondary">{t("m56.entry.reversesEarlier")}</p>
      )}
    </li>
  );
}

function TopUpRow({ topUp }: { readonly topUp: TopUp }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-body-sm font-semibold text-text-primary">
          {formatMoney(topUp.amount, topUp.currency, safeLocale)}
        </p>
        <Badge tone={TOP_UP_TONE[topUp.status]}>
          {t(`m56.topUp.status.${camel(topUp.status)}`)}
        </Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m56.topUp.provider", { provider: topUp.provider })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {formatDateTime(topUp.createdAt, { locale: safeLocale, timeZone })}
      </p>
    </li>
  );
}
