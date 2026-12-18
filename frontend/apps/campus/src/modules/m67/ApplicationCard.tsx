import type {
  PlacementApplication,
  PlacementApplicationStatus,
  PlacementDrive,
  PlacementOffer,
  PlacementOfferStatus,
} from "@nexus/contracts";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { usePlacementOffers } from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./DrivesTab";
import { RespondOfferActions, WithdrawApplicationAction } from "./LearnerActions";
import { MakeOfferDialog, RevokeOfferDialog } from "./OfferDialogs";
import { PlacementFileLink } from "./PlacementFileLink";
import { RoundResultActions } from "./RoundResultActions";

const APPLICATION_STATUS_TONE: Readonly<
  Record<PlacementApplicationStatus, "neutral" | "info" | "brand" | "success" | "danger">
> = {
  applied: "neutral",
  shortlisted: "info",
  in_rounds: "brand",
  selected: "success",
  not_selected: "danger",
  withdrawn: "neutral",
};

const OFFER_STATUS_TONE: Readonly<
  Record<PlacementOfferStatus, "info" | "success" | "warning" | "danger">
> = {
  offered: "info",
  accepted: "success",
  declined: "warning",
  revoked: "danger",
};

export function ApplicationCard({
  application,
  drive,
  open,
  onToggle,
  onNotice,
}: {
  readonly application: PlacementApplication;
  readonly drive: PlacementDrive | undefined;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const learnerName = usePatientName("learner", application.learnerId);

  return (
    <li className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">
              {drive?.title ?? t("m67.common.unknownDrive")}
            </h3>
            <Badge tone={APPLICATION_STATUS_TONE[application.status]}>
              {t(`m67.application.status.${camel(application.status)}`)}
            </Badge>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{learnerName}</span>
            <span>
              {t("m67.application.round", {
                n: application.currentRound,
                total: drive?.rounds.length ?? 0,
              })}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PlacementFileLink fileId={application.resumeFileId} kind="resume" onNotice={onNotice} />
          <MakeOfferDialog application={application} drive={drive} onNotice={onNotice} />
          <WithdrawApplicationAction application={application} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m67.application.hideOffers" : "m67.application.showOffers")}
          </Button>
        </div>
      </div>
      <RoundResultActions application={application} drive={drive} onNotice={onNotice} />
      {open && <ApplicationOffers applicationId={application.id} onNotice={onNotice} />}
    </li>
  );
}

function ApplicationOffers({
  applicationId,
  onNotice,
}: {
  readonly applicationId: string;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const offers = usePlacementOffers({ applicationId });

  if (!offers.data) return <TimeQueryState query={offers} />;

  return (
    <div className="space-y-2 border-t border-border-default pt-2">
      <h4 className="text-body-sm font-semibold text-text-primary">{t("m67.offer.section")}</h4>
      {offers.data.items.length === 0 ? (
        <p className="text-body-sm text-text-secondary">{t("m67.offer.empty")}</p>
      ) : (
        <ul aria-label={t("m67.offer.section")} className="space-y-2">
          {offers.data.items.map((offer) => (
            <OfferRow key={offer.id} offer={offer} onNotice={onNotice} />
          ))}
        </ul>
      )}
    </div>
  );
}

function OfferRow({
  offer,
  onNotice,
}: {
  readonly offer: PlacementOffer;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  const joining =
    offer.joiningOn !== null
      ? formatDate(offer.joiningOn, { locale: safeLocale, timeZone })
      : t("m67.common.none");
  const responded =
    offer.respondedAt !== null
      ? formatDateTime(offer.respondedAt, { locale: safeLocale, timeZone })
      : t("m67.common.none");

  return (
    <li className="rounded-md border border-border-default bg-bg-raised p-2 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-text-primary">{offer.role}</span>
          <Badge tone={OFFER_STATUS_TONE[offer.status]}>
            {t(`m67.offer.status.${camel(offer.status)}`)}
          </Badge>
        </div>
        <span className="font-semibold text-text-primary">
          {t("m67.offer.ctc", {
            amount: formatMoney(offer.ctcAnnual, offer.currency, safeLocale),
          })}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-text-secondary">
        <span>{t("m67.offer.joining", { date: joining })}</span>
        <span>{t("m67.offer.responded", { time: responded })}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-2">
        {offer.offerLetterFileId !== null && (
          <PlacementFileLink
            fileId={offer.offerLetterFileId}
            kind="offer_letter"
            onNotice={onNotice}
          />
        )}
        <RevokeOfferDialog offer={offer} onNotice={onNotice} />
        <RespondOfferActions offer={offer} onNotice={onNotice} />
      </div>
    </li>
  );
}
