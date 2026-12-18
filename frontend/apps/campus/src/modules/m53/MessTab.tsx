import type { HostelBlock, MessSubscription } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useHostelBlocks, useMessSubscriptions } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { useMemo } from "react";
import { camel, useCalendarDate } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./BlocksTab";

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
  const subscriptions = useMessSubscriptions();

  const blockNames = useMemo(() => new Map(blocks.map((b) => [b.id, b.name])), [blocks]);

  return (
    <section className="space-y-4">
      <h2 className="text-section-title font-semibold">{t("m53.tab.mess")}</h2>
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
              blockName={blockNames.get(sub.blockId) ?? t("m53.block.unknown")}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function MessCard({
  subscription,
  blockName,
}: {
  readonly subscription: MessSubscription;
  readonly blockName: string;
}) {
  const t = useText();
  const formatCalDate = useCalendarDate();
  const learnerName = usePatientName("learner", subscription.learnerId);

  return (
    <li className={card}>
      <h3 className="font-semibold text-text-primary">{learnerName}</h3>
      <p className="text-body-sm text-text-secondary">{blockName}</p>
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
