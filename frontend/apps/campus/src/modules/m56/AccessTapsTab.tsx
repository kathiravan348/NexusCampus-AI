import { AccessTapSchema, type AccessTap } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useAccessTaps, useCampusCardsByIds } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { AccessTapForm } from "./AccessTapForm";
import { card } from "./WalletsTab";

type TapResult = AccessTap["result"];

const RESULT_TONE: Readonly<Record<TapResult, "success" | "danger">> = {
  granted: "success",
  denied: "danger",
};

/** Door and turnstile access taps (M56, `m56.wallet.manage` only): card last 4 digits only. */
export function AccessTapsTab() {
  const t = useText();
  const [result, setResult] = useState<TapResult | "">("");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const tapsFilter = result === "" ? {} : { result };
  const paging = usePageState(JSON.stringify(tapsFilter));
  const taps = useAccessTaps({ ...tapsFilter, ...pageOf(paging) });
  const shownCards = useCampusCardsByIds((taps.data?.items ?? []).map((tap) => tap.cardId));

  const options = [
    { value: "", label: t("m56.filter.allResults") },
    ...AccessTapSchema.shape.result.options.map((value) => ({
      value,
      label: t(`m56.tap.result.${camel(value)}`),
    })),
  ];

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m56.tab.accessTaps")}</h2>
        <AccessTapForm onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      <div className="max-w-xs">
        <Select
          label={t("m56.filter.result")}
          options={options}
          value={result}
          onChange={(event) => setResult(event.target.value as TapResult | "")}
        />
      </div>
      {!taps.data ? (
        <TimeQueryState query={taps} />
      ) : taps.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m56.tab.accessTaps")} className="grid gap-2 sm:grid-cols-2">
          {taps.data.items.map((tap) => (
            <AccessTapRow
              key={tap.id}
              tap={tap}
              last4={shownCards.get(tap.cardId)?.cardNumberLast4 ?? null}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={taps.data} loading={taps.isPlaceholderData} />
    </section>
  );
}

function AccessTapRow({ tap, last4 }: { readonly tap: AccessTap; readonly last4: string | null }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-text-primary">
          {last4 !== null ? t("m56.card.ending", { last4 }) : t("m56.tap.unknownCard")}
        </h3>
        <Badge tone={RESULT_TONE[tap.result]}>{t(`m56.tap.result.${camel(tap.result)}`)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m56.tap.reader", { reader: tap.readerId })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {formatDateTime(tap.at, { locale: safeLocale, timeZone })}
      </p>
      {tap.deniedReason !== null && (
        <p className="text-body-sm text-text-primary">
          {t(`m56.tap.deniedReason.${camel(tap.deniedReason)}`)}
        </p>
      )}
    </li>
  );
}
