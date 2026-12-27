import type { CampusCard } from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useCampusCards } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { CardActions } from "./CardActions";
import { IssueCardDialog } from "./IssueCardDialog";
import { card } from "./WalletsTab";

const FORM_TONE: Readonly<Record<CampusCard["form"], "neutral" | "info">> = {
  physical: "neutral",
  virtual: "info",
};

const STATUS_TONE: Readonly<
  Record<CampusCard["status"], "success" | "warning" | "danger" | "neutral">
> = {
  active: "success",
  lost: "warning",
  blocked: "danger",
  expired: "neutral",
};

/** Campus cards list (M56, `m56.wallet.read`): shows only the last 4 digits of each card. */
export function CardsTab() {
  const t = useText();
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState();
  const cards = useCampusCards(pageOf(paging));

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m56.tab.cards")}</h2>
        <IssueCardDialog mode="issue" onNotice={setNotice} />
      </div>
      <div aria-live="polite" aria-atomic="true">
        {notice && (
          <p role="status" className="text-body-sm text-text-primary">
            {t(notice)}
          </p>
        )}
      </div>
      {!cards.data ? (
        <TimeQueryState query={cards} />
      ) : cards.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m56.tab.cards")} className="grid gap-2 sm:grid-cols-2">
          {cards.data.items.map((item) => (
            <CampusCardRow key={item.id} item={item} onNotice={setNotice} />
          ))}
        </ul>
      )}
      <Pager state={paging} data={cards.data} loading={cards.isPlaceholderData} />
    </section>
  );
}

function CampusCardRow({
  item,
  onNotice,
}: {
  readonly item: CampusCard;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const holder = usePatientName(item.holderKind, item.holderRefId);

  return (
    <li className={card}>
      <h3 className="font-semibold text-text-primary">{holder}</h3>
      <p className="text-body-sm font-medium text-text-primary">
        {t("m56.card.ending", { last4: item.cardNumberLast4 })}
      </p>
      <div className="flex flex-wrap gap-2">
        <Badge tone={FORM_TONE[item.form]}>{t(`m56.card.form.${camel(item.form)}`)}</Badge>
        <Badge tone={STATUS_TONE[item.status]}>{t(`m56.card.status.${camel(item.status)}`)}</Badge>
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m56.card.issuedOn", { date: formatDate(item.issuedOn, { locale: safeLocale }) })}
      </p>
      <p className="text-body-sm text-text-secondary">
        {item.expiresOn !== null
          ? t("m56.card.expiresOn", { date: formatDate(item.expiresOn, { locale: safeLocale }) })
          : t("m56.card.noExpiry")}
      </p>
      <CardActions card={item} onNotice={onNotice} />
    </li>
  );
}
