import type { HostelBlock, MessSubscription } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useHostelBlocks, useMessSubscriptions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM53Permission } from "./actionError";
import { card } from "./BlocksTab";
import { MessDialog } from "./MessDialog";

/** Mess subscriptions (M53). Server scopes rows per role; block names load only with `m53.hostel.read`. */
export function MessTab({ canReadBlocks }: { readonly canReadBlocks: boolean }) {
  return canReadBlocks ? <MessWithBlocks /> : <MessContent blocks={[]} />;
}

function MessWithBlocks() {
  const blocks = useHostelBlocks();
  return <MessContent blocks={blocks.data?.items ?? []} />;
}

function MessContent({ blocks }: { readonly blocks: readonly HostelBlock[] }) {
  const t = useText();
  const online = useOnline();
  const canManage = useM53Permission("m53.hostel.manage");
  const [notice, setNotice] = useState<MessageKey | null>(null);
  const paging = usePageState();
  const subscriptions = useMessSubscriptions(pageOf(paging));

  const blockNames = useMemo(() => new Map(blocks.map((b) => [b.id, b.name])), [blocks]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m53.tab.mess")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <MessDialog blocks={blocks} onNotice={setNotice} />
          {canManage && !online && (
            <p className="text-body-sm text-text-secondary">{t("m53.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      {!subscriptions.data ? (
        <TimeQueryState query={subscriptions} />
      ) : subscriptions.data.items.length === 0 ? (
        <EmptyState title={t("common.empty")} />
      ) : (
        <ul aria-label={t("m53.tab.mess")} className="grid gap-3 sm:grid-cols-2">
          {subscriptions.data.items.map((sub) => (
            <MessCard
              key={sub.id}
              subscription={sub}
              blocks={blocks}
              blockName={blockNames.get(sub.blockId) ?? t("m53.block.unknown")}
              onNotice={setNotice}
            />
          ))}
        </ul>
      )}
      <Pager state={paging} data={subscriptions.data} loading={subscriptions.isPlaceholderData} />
    </section>
  );
}

function MessCard({
  subscription,
  blocks,
  blockName,
  onNotice,
}: {
  readonly subscription: MessSubscription;
  readonly blocks: readonly HostelBlock[];
  readonly blockName: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const formatCalDate = useCalendarDate();
  const learnerName = usePatientName("learner", subscription.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h3 className="font-semibold text-text-primary">{learnerName}</h3>
          <p className="text-body-sm text-text-secondary">{blockName}</p>
        </div>
        <MessDialog subscription={subscription} blocks={blocks} onNotice={onNotice} />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {subscription.services.map((service) => (
          <Badge key={service} tone="info">
            {t(`m53.mess.service.${camel(service)}`)}
          </Badge>
        ))}
        {subscription.dietTags.map((tag) => (
          <Badge key={tag} tone="neutral">
            {t(`m53.mess.diet.${camel(tag)}`)}
          </Badge>
        ))}
      </div>
      <p className="text-body-sm text-text-secondary">
        {t("m53.dates.period", {
          from: formatCalDate(subscription.fromDate),
          to: formatCalDate(subscription.toDate),
        })}
      </p>
    </li>
  );
}
