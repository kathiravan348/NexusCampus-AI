import {
  PlacementApplicationStatusSchema,
  type PlacementApplication,
  type PlacementApplicationStatus,
  type PlacementDrive,
  type PlacementOffer,
  type PlacementOfferStatus,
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
import { usePlacementApplications, usePlacementDrives, usePlacementOffers } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { usePatientName } from "../m61/usePatientName";
import { card } from "./DrivesTab";
import { RespondOfferActions, WithdrawApplicationAction } from "./LearnerActions";
import { MakeOfferDialog, RevokeOfferDialog } from "./OfferDialogs";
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

/**
 * Placement applications and offers (M67, `m67.placement.read`).
 * Offers load only when an application is expanded; never renders `resumeFileId` or `offerLetterFileId`.
 */
export function ApplicationsTab({
  canManage,
  canSubmit,
}: {
  readonly canManage: boolean;
  readonly canSubmit: boolean;
}) {
  const t = useText();
  const online = useOnline();
  const [driveId, setDriveId] = useState("");
  const [status, setStatus] = useState<PlacementApplicationStatus | "">("");
  const [openApplicationId, setOpenApplicationId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const drives = usePlacementDrives();
  const applications = usePlacementApplications({
    ...(driveId === "" ? {} : { driveId }),
    ...(status === "" ? {} : { status }),
  });

  const driveById = useMemo(
    () => new Map((drives.data?.items ?? []).map((drive) => [drive.id, drive])),
    [drives.data],
  );

  const driveOptions = [
    { value: "", label: t("m67.filter.allDrives") },
    ...(drives.data?.items ?? []).map((drive) => ({ value: drive.id, label: drive.title })),
  ];

  const statusOptions = [
    { value: "", label: t("m67.filter.allStatuses") },
    ...PlacementApplicationStatusSchema.options.map((value) => ({
      value,
      label: t(`m67.application.status.${camel(value)}`),
    })),
  ];

  const items = applications.data?.items ?? null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-section-title font-semibold">{t("m67.tab.applications")}</h2>
        {(canManage || canSubmit) && !online && (
          <p className="text-body-sm text-text-secondary">{t("m67.action.offline")}</p>
        )}
      </div>
      {notice && (
        <p role="status" className="text-body-sm text-text-secondary">
          {t(notice)}
        </p>
      )}
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m67.filter.drive")}
            options={driveOptions}
            value={driveId}
            onChange={(event) => {
              setDriveId(event.target.value);
              setOpenApplicationId(null);
            }}
          />
        </div>
        <div className="min-w-44 max-w-xs flex-1">
          <Select
            label={t("m67.filter.status")}
            options={statusOptions}
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as PlacementApplicationStatus | "");
              setOpenApplicationId(null);
            }}
          />
        </div>
      </div>
      {!items ? (
        <TimeQueryState query={applications} />
      ) : items.length === 0 ? (
        <EmptyState title={t("m67.application.empty")} />
      ) : (
        <ul aria-label={t("m67.tab.applications")} className="space-y-3">
          {items.map((application) => {
            const open = openApplicationId === application.id;
            return (
              <ApplicationCard
                key={application.id}
                application={application}
                drive={driveById.get(application.driveId)}
                open={open}
                onToggle={() => setOpenApplicationId(open ? null : application.id)}
                onNotice={setNotice}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ApplicationCard({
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
        <RevokeOfferDialog offer={offer} onNotice={onNotice} />
        <RespondOfferActions offer={offer} onNotice={onNotice} />
      </div>
    </li>
  );
}
