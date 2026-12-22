import type {
  PlacementDrive,
  PlacementDriveMode,
  PlacementDriveStatus,
  Recruiter,
} from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { Badge, Button } from "@nexus/ui-core";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { formatDriveCtc } from "./actionError";
import { ApplyDialog } from "./ApplyDialog";
import { DriveActions } from "./DriveActions";

const DRIVE_STATUS_TONE: Readonly<
  Record<PlacementDriveStatus, "neutral" | "info" | "warning" | "success">
> = {
  draft: "neutral",
  open: "info",
  closed: "warning",
  completed: "success",
};

const DRIVE_MODE_TONE: Readonly<Record<PlacementDriveMode, "brand" | "info" | "neutral">> = {
  on_campus: "brand",
  virtual: "info",
  off_campus: "neutral",
};

const cardClass = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

export function DriveCard({
  drive,
  recruiter,
  programNames,
  open,
  alreadyApplied,
  onToggle,
  onNotice,
}: {
  readonly drive: PlacementDrive;
  readonly recruiter: Recruiter | undefined;
  readonly programNames: ReadonlyMap<string, string>;
  readonly open: boolean;
  readonly alreadyApplied: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;

  const ctcText = formatDriveCtc(drive, safeLocale, t);
  const programmes =
    drive.eligibility.programmeIds.length > 0
      ? drive.eligibility.programmeIds
          .map((id) => programNames.get(id) ?? t("m67.common.unknownProgramme"))
          .join(", ")
      : t("m67.drive.allProgrammes");
  const minGrade =
    drive.eligibility.minGradePointBps !== null
      ? t("m67.drive.eligibilityMinGradePercent", {
          percent: formatNumber(drive.eligibility.minGradePointBps / 100, safeLocale),
        })
      : t("m67.common.none");
  const years =
    drive.eligibility.graduationYears.length > 0
      ? drive.eligibility.graduationYears.join(", ")
      : t("m67.common.none");
  const backlogs =
    drive.eligibility.maxActiveBacklogs !== null
      ? formatNumber(drive.eligibility.maxActiveBacklogs, safeLocale)
      : t("m67.common.none");

  return (
    <li className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-text-primary">{drive.title}</h3>
            <Badge tone={DRIVE_STATUS_TONE[drive.status]}>
              {t(`m67.drive.status.${camel(drive.status)}`)}
            </Badge>
            <Badge tone={DRIVE_MODE_TONE[drive.mode]}>
              {t(`m67.drive.mode.${camel(drive.mode)}`)}
            </Badge>
            {recruiter?.status === "blocked" && (
              <Badge tone="danger">{t("m67.recruiter.blocked")}</Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-body-sm text-text-secondary">
            <span>{recruiter?.name ?? t("m67.common.unknownRecruiter")}</span>
            {recruiter && <span>{recruiter.sector}</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ApplyDialog drive={drive} alreadyApplied={alreadyApplied} onNotice={onNotice} />
          <DriveActions drive={drive} onNotice={onNotice} />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="min-h-11"
            aria-expanded={open}
            onClick={onToggle}
          >
            {t(open ? "m67.drive.hideDetails" : "m67.drive.showDetails")}
          </Button>
        </div>
      </div>
      <div className="space-y-1 text-body-sm text-text-secondary">
        <p>
          {t("m67.drive.opensCloses", {
            opens: formatDateTime(drive.opensAt, { locale: safeLocale, timeZone }),
            closes: formatDateTime(drive.closesAt, { locale: safeLocale, timeZone }),
          })}
        </p>
        <p>{t("m67.drive.roles", { roles: drive.roles.join(", ") })}</p>
        <p>{t("m67.drive.rounds", { rounds: drive.rounds.join(" → ") })}</p>
        <p className="font-medium text-text-primary">{ctcText}</p>
        <p>{t("m67.drive.eligibilityProgrammes", { programmes })}</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>{t("m67.drive.checkedByTeam")}</span>
          <span>{t("m67.drive.eligibilityMinGrade", { value: minGrade })}</span>
          <span>{t("m67.drive.eligibilityBacklogs", { value: backlogs })}</span>
          <span>{t("m67.drive.eligibilityYears", { years })}</span>
        </div>
      </div>
      {open && recruiter && (
        <div className="border-t border-border-default pt-2 text-body-sm text-text-primary">
          <p>
            {t("m67.recruiter.contact", {
              name: recruiter.contactName,
              email: recruiter.contactEmail,
            })}
          </p>
        </div>
      )}
    </li>
  );
}
