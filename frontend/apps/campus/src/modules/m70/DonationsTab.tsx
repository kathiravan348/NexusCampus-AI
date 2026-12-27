import { DonationMethodSchema, type Donation, type DonationMethod } from "@nexus/contracts";
import { formatDate, formatMoney, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useAlumni, useCampaigns, useDonations, useEndowmentFunds } from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "./AlumniTab";
import { DonationDialog, RefundDialog } from "./DonationDialogs";
import { WriteNotice } from "./DialogFooter";
import { RefundEntry } from "./RefundEntry";

const METHOD_TONE: Readonly<Record<DonationMethod, "brand" | "info" | "neutral">> = {
  online: "brand",
  bank_transfer: "info",
  cheque: "neutral",
  cash: "neutral",
};

/**
 * Donations (M70, `m70.donation.manage`; D192 rule 3, V-2, V-7).
 * Mounted only for the donation office. Never renders `providerReference`.
 * Anonymous gifts still show the donor name to this office with an "Anonymous" badge.
 */
export function DonationsTab() {
  const t = useText();
  const [campaignId, setCampaignId] = useState("");
  const [method, setMethod] = useState<DonationMethod | "">("");

  const campaigns = useCampaigns();
  const funds = useEndowmentFunds();
  const alumni = useAlumni();
  const donationsFilter = {
    ...(campaignId === "" ? {} : { campaignId }),
    ...(method === "" ? {} : { method }),
  };
  const paging = usePageState(JSON.stringify(donationsFilter));
  const donations = useDonations({ ...donationsFilter, ...pageOf(paging) });

  const alumnusNames = useMemo(
    () => new Map((alumni.data?.items ?? []).map((row) => [row.id, row.name])),
    [alumni.data],
  );
  const campaignTitles = useMemo(
    () => new Map((campaigns.data?.items ?? []).map((row) => [row.id, row.title])),
    [campaigns.data],
  );
  const fundNames = useMemo(
    () => new Map((funds.data?.items ?? []).map((row) => [row.id, row.name])),
    [funds.data],
  );

  const campaignOptions = [
    { value: "", label: t("m70.filter.allCampaigns") },
    ...(campaigns.data?.items ?? []).map((row) => ({ value: row.id, label: row.title })),
  ];

  const methodOptions = [
    { value: "", label: t("m70.filter.allMethods") },
    ...DonationMethodSchema.options.map((value) => ({
      value,
      label: t(`m70.donation.method.${camel(value)}`),
    })),
  ];

  const rows = donations.data?.items ?? null;

  return (
    <WriteNotice>
      <section className="space-y-4">
        <h2 className="text-section-title font-semibold">{t("m70.tab.donations")}</h2>
        <DonationDialog
          alumni={alumni.data?.items ?? []}
          campaigns={campaigns.data?.items ?? []}
          funds={funds.data?.items ?? []}
        />
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m70.filter.campaign")}
              options={campaignOptions}
              value={campaignId}
              onChange={(event) => setCampaignId(event.target.value)}
            />
          </div>
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m70.filter.method")}
              options={methodOptions}
              value={method}
              onChange={(event) => setMethod(event.target.value as DonationMethod | "")}
            />
          </div>
        </div>
        {!rows ? (
          <TimeQueryState query={donations} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("m70.donation.empty")} />
        ) : (
          <ul aria-label={t("m70.tab.donations")} className="space-y-3">
            {rows.map((donation) => {
              const none = t("m70.common.none");
              const donor =
                donation.alumnusId !== null
                  ? (alumnusNames.get(donation.alumnusId) ?? none)
                  : (donation.donorName ?? none);
              const campaignTitle =
                donation.campaignId !== null
                  ? (campaignTitles.get(donation.campaignId) ?? null)
                  : null;
              const fundName =
                donation.fundId !== null ? (fundNames.get(donation.fundId) ?? null) : null;
              const designation =
                campaignTitle !== null && fundName !== null
                  ? t("m70.donation.designationBoth", { campaign: campaignTitle, fund: fundName })
                  : (campaignTitle ?? fundName ?? none);
              return (
                <DonationCard
                  key={donation.id}
                  donation={donation}
                  donor={donor}
                  designation={designation}
                />
              );
            })}
          </ul>
        )}
        <Pager state={paging} data={donations.data} loading={donations.isPlaceholderData} />
      </section>
    </WriteNotice>
  );
}

function DonationCard({
  donation,
  donor,
  designation,
}: {
  readonly donation: Donation;
  readonly donor: string;
  readonly designation: string;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  return (
    <li className={card}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text-primary">{donor}</span>
          {donation.anonymous && <Badge tone="neutral">{t("m70.donation.anonymous")}</Badge>}
          <Badge tone={METHOD_TONE[donation.method]}>
            {t(`m70.donation.method.${camel(donation.method)}`)}
          </Badge>
          {donation.refundedAt !== null && (
            <Badge tone="danger">
              {t("m70.donation.refundedOn", {
                date: formatDate(donation.refundedAt, { locale: safeLocale, timeZone }),
              })}
            </Badge>
          )}
        </div>
        <span className="font-semibold text-text-primary">
          {formatMoney(donation.amount, donation.currency, safeLocale)}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
        <span>{designation}</span>
        <span>
          {t("m70.donation.receivedOn", {
            date: formatDate(donation.receivedAt, { locale: safeLocale, timeZone }),
          })}
        </span>
        <span>
          {donation.receiptNumber !== null
            ? t("m70.donation.receipt", { number: donation.receiptNumber })
            : t("m70.donation.receiptPending")}
        </span>
      </div>
      <RefundDialog donation={donation} />
      <RefundEntry donation={donation} />
    </li>
  );
}
