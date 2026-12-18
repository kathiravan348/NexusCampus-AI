import {
  InternationalSponsorSchema,
  type InternationalProfile,
  type InternationalSponsor,
  type VisaKind,
  type VisaRecord,
  type VisaStatus,
} from "@nexus/contracts";
import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText, type MessageKey } from "@nexus/i18n";
import { useInternationalProfiles, useVisaRecords } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { useM69Permission } from "./actionError";
import { ProfileDialog } from "./ProfileDialogs";
import { AddVisaDialog, VisaStatusActions } from "./VisaDialogs";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function countryName(code: string, locale: string): string {
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  try {
    return new Intl.DisplayNames([safeLocale], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

const SPONSOR_TONE: Readonly<
  Record<InternationalSponsor, "neutral" | "info" | "brand" | "success">
> = {
  self: "neutral",
  family: "info",
  scholarship: "brand",
  employer: "success",
  government: "brand",
};

const VISA_KIND_TONE: Readonly<Record<VisaKind, "info" | "brand" | "neutral">> = {
  student: "info",
  exchange: "brand",
  dependant: "neutral",
  work: "neutral",
  other: "neutral",
};

const VISA_STATUS_TONE: Readonly<
  Record<VisaStatus, "neutral" | "info" | "success" | "danger" | "warning">
> = {
  planned: "neutral",
  applied: "info",
  granted: "success",
  refused: "danger",
  expired: "warning",
};

/**
 * International learners and visas (M69, `m69.international.read`).
 * Passport and visa references show only the last four characters (D192 rule 5).
 * File ids are never rendered; only file counts appear. Visas load only when a learner opens.
 */
export function LearnersTab() {
  const t = useText();
  const online = useOnline();
  const canManage = useM69Permission("m69.international.manage");
  const [sponsor, setSponsor] = useState<InternationalSponsor | "">("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const profiles = useInternationalProfiles(sponsor === "" ? {} : { sponsor });

  const sponsorOptions = [
    { value: "", label: t("m69.filter.allSponsors") },
    ...InternationalSponsorSchema.options.map((value) => ({
      value,
      label: t(`m69.learner.sponsor.${camel(value)}`),
    })),
  ];

  const rows = profiles.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m69.tab.learners")}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <ProfileDialog onNotice={setNotice} />
          {canManage && !online && (
            <p className="text-body-sm text-text-secondary">{t("m69.action.offline")}</p>
          )}
        </div>
      </div>
      {notice && (
        <p role="status" aria-live="polite" className="text-body-sm text-success-text">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m69.filter.sponsor")}
            options={sponsorOptions}
            value={sponsor}
            onChange={(event) => {
              setSponsor(event.target.value as InternationalSponsor | "");
              setOpenId(null);
            }}
          />
        </div>
      </div>
      {!rows ? (
        <TimeQueryState query={profiles} />
      ) : rows.length === 0 ? (
        <EmptyState title={t("m69.learner.empty")} />
      ) : (
        <ul aria-label={t("m69.tab.learners")} className="space-y-3">
          {rows.map((profile) => {
            const open = openId === profile.id;
            return (
              <LearnerCard
                key={profile.id}
                profile={profile}
                open={open}
                onToggle={() => setOpenId(open ? null : profile.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function LearnerCard({
  profile,
  open,
  onToggle,
  onNotice,
}: {
  readonly profile: InternationalProfile;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const learnerName = usePatientName("learner", profile.learnerId);

  const primaryCountry = countryName(profile.nationality, locale);
  const nationalityText =
    profile.secondNationality !== null
      ? t("m69.learner.nationalityDual", {
          nationality: primaryCountry,
          second: countryName(profile.secondNationality, locale),
        })
      : t("m69.learner.nationality", { nationality: primaryCountry });

  const arrivalText =
    profile.arrivalOn !== null
      ? formatDate(profile.arrivalOn, { locale: safeLocale, timeZone })
      : t("m69.common.none");

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{learnerName}</h3>
            <Badge tone={SPONSOR_TONE[profile.sponsor]}>
              {t(`m69.learner.sponsor.${camel(profile.sponsor)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-secondary">
            <span>{nationalityText}</span>
            <span>{t("m69.learner.arrival", { date: arrivalText })}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProfileDialog profile={profile} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m69.learner.hideVisas" : "m69.learner.showVisas")}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-text-primary">
        <span>{t("m69.learner.passport", { last4: profile.passportLast4 })}</span>
        <span className="text-text-secondary">
          {t("m69.learner.passportExpires", {
            date: formatDate(profile.passportExpiresOn, { locale: safeLocale, timeZone }),
          })}
        </span>
      </div>
      {open && <LearnerVisas learnerId={profile.learnerId} onNotice={onNotice} />}
    </li>
  );
}

function LearnerVisas({
  learnerId,
  onNotice,
}: {
  readonly learnerId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const visas = useVisaRecords({ learnerId });
  const rows = visas.data?.items ?? null;

  return (
    <div className="space-y-2 border-t border-border-default pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-body-sm font-semibold text-text-primary">{t("m69.visa.heading")}</h4>
        <AddVisaDialog learnerId={learnerId} onNotice={onNotice} />
      </div>
      {!rows ? (
        <TimeQueryState query={visas} />
      ) : rows.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m69.visa.empty")}</p>
      ) : (
        <ul aria-label={t("m69.visa.heading")} className="space-y-2">
          {rows.map((visa) => (
            <VisaItem key={visa.id} visa={visa} onNotice={onNotice} />
          ))}
        </ul>
      )}
    </div>
  );
}

function VisaItem({
  visa,
  onNotice,
}: {
  readonly visa: VisaRecord;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  const referenceText =
    visa.referenceLast4 !== null
      ? t("m69.visa.reference", { last4: visa.referenceLast4 })
      : t("m69.common.none");
  const issuedText =
    visa.issuedOn !== null
      ? formatDate(visa.issuedOn, { locale: safeLocale, timeZone })
      : t("m69.common.none");
  const expiresText =
    visa.expiresOn !== null
      ? formatDate(visa.expiresOn, { locale: safeLocale, timeZone })
      : t("m69.common.none");

  return (
    <li className="min-w-0 space-y-1 break-words rounded-md border border-border-default p-2 text-body-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-text-primary">{countryName(visa.country, locale)}</span>
        <Badge tone={VISA_KIND_TONE[visa.kind]}>{t(`m69.visa.kind.${camel(visa.kind)}`)}</Badge>
        <Badge tone={VISA_STATUS_TONE[visa.status]}>
          {t(`m69.visa.status.${camel(visa.status)}`)}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
        <span>{referenceText}</span>
        <span>{t("m69.visa.issued", { date: issuedText })}</span>
        <span>{t("m69.visa.expires", { date: expiresText })}</span>
        <span>{t("m69.visa.filesCount", { count: visa.fileIds.length })}</span>
      </div>
      <p className="text-text-secondary">
        {t("m69.visa.conditions", { conditions: visa.conditions ?? t("m69.common.none") })}
      </p>
      <VisaStatusActions visa={visa} onNotice={onNotice} />
    </li>
  );
}
