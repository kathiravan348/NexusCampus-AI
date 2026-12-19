import {
  CampaignStatusSchema,
  type Campaign,
  type CampaignStatus,
  type EndowmentFund,
} from "@nexus/contracts";
import { formatDate, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCampaigns, useEndowmentFunds } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./AlumniTab";
import { CampaignDialog, FundDialog } from "./CampaignDialogs";
import { WriteNotice } from "./DialogFooter";

const CAMPAIGN_STATUS_TONE: Readonly<Record<CampaignStatus, "neutral" | "success" | "warning">> = {
  draft: "neutral",
  live: "success",
  closed: "warning",
};

/** Endowment funds and fundraising campaigns (M70, `m70.alumni.read`). */
export function FundraisingTab() {
  const t = useText();
  const [status, setStatus] = useState<CampaignStatus | "">("");

  const funds = useEndowmentFunds();
  const campaigns = useCampaigns(status === "" ? {} : { status });

  const fundNames = useMemo(
    () => new Map((funds.data?.items ?? []).map((fund) => [fund.id, fund.name])),
    [funds.data],
  );

  const statusOptions = [
    { value: "", label: t("m70.filter.allStatuses") },
    ...CampaignStatusSchema.options.map((value) => ({
      value,
      label: t(`m70.campaign.status.${camel(value)}`),
    })),
  ];

  const fundRows = funds.data?.items ?? null;
  const campaignRows = campaigns.data?.items ?? null;

  return (
    <WriteNotice>
      <div className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-section-title font-semibold">{t("m70.fundraising.fundsHeading")}</h2>
          <FundDialog />
          {!fundRows ? (
            <TimeQueryState query={funds} />
          ) : fundRows.length === 0 ? (
            <EmptyState title={t("m70.fundraising.fundsEmpty")} />
          ) : (
            <ul aria-label={t("m70.fundraising.fundsHeading")} className="space-y-3">
              {fundRows.map((fund) => (
                <FundCard key={fund.id} fund={fund} />
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-4">
          <h2 className="text-section-title font-semibold">
            {t("m70.fundraising.campaignsHeading")}
          </h2>
          <CampaignDialog funds={fundRows ?? []} />
          <div className="max-w-xs">
            <Select
              label={t("m70.filter.status")}
              options={statusOptions}
              value={status}
              onChange={(event) => setStatus(event.target.value as CampaignStatus | "")}
            />
          </div>
          {!campaignRows ? (
            <TimeQueryState query={campaigns} />
          ) : campaignRows.length === 0 ? (
            <EmptyState title={t("m70.fundraising.campaignsEmpty")} />
          ) : (
            <ul aria-label={t("m70.fundraising.campaignsHeading")} className="space-y-3">
              {campaignRows.map((campaign) => (
                <CampaignCard
                  key={campaign.id}
                  campaign={campaign}
                  funds={fundRows ?? []}
                  fundName={
                    campaign.fundId !== null
                      ? (fundNames.get(campaign.fundId) ?? t("m70.fundraising.generalFund"))
                      : t("m70.fundraising.generalFund")
                  }
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </WriteNotice>
  );
}

function FundCard({ fund }: { readonly fund: EndowmentFund }) {
  const t = useText();
  const { locale } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-text-primary">{fund.name}</h3>
          {fund.restricted && <Badge tone="warning">{t("m70.fundraising.restricted")}</Badge>}
        </div>
        <span className="font-semibold text-text-primary">
          {t("m70.fundraising.corpus", {
            amount: formatMoney(fund.corpus, fund.currency, safeLocale),
          })}
        </span>
      </div>
      <p className="text-body-sm text-text-secondary">{fund.purpose}</p>
      <FundDialog fund={fund} />
    </li>
  );
}

function CampaignCard({
  campaign,
  fundName,
  funds,
}: {
  readonly campaign: Campaign;
  readonly fundName: string;
  readonly funds: readonly EndowmentFund[];
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-text-primary">{campaign.title}</h3>
          <Badge tone={CAMPAIGN_STATUS_TONE[campaign.status]}>
            {t(`m70.campaign.status.${camel(campaign.status)}`)}
          </Badge>
        </div>
        <span className="font-semibold text-text-primary">
          {t("m70.fundraising.goal", {
            amount: formatMoney(campaign.goal, campaign.currency, safeLocale),
          })}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
        <span>{t("m70.fundraising.fund", { fund: fundName })}</span>
        <span>
          {t("m70.fundraising.dates", {
            starts: formatDate(campaign.startsOn, { locale: safeLocale, timeZone }),
            ends: formatDate(campaign.endsOn, { locale: safeLocale, timeZone }),
          })}
        </span>
      </div>
      <CampaignDialog campaign={campaign} funds={funds} />
    </li>
  );
}
