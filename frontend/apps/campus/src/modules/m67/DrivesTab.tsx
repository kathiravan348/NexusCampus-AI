import {
  PlacementDriveStatusSchema,
  type PlacementDrive,
  type PlacementDriveMode,
  type PlacementDriveStatus,
  type Recruiter,
} from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { usePlacementDrives, usePrograms, useRecruiters } from "@nexus/services";
import { Badge, Button, EmptyState, Select } from "@nexus/ui-core";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { useRuntime } from "../../app/TenantRuntime";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { formatDriveCtc } from "./actionError";
import { DriveActions } from "./DriveActions";
import { AddDriveDialog } from "./DriveDialogs";
import { RecruiterActions, RecruiterDialog } from "./RecruiterDialog";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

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

const EMPTY_PROGRAMS = new Map<string, string>();
const ProgramNamesContext = createContext<ReadonlyMap<string, string>>(EMPTY_PROGRAMS);

function ProgramNamesProvider({ children }: { readonly children: ReactNode }) {
  const programs = usePrograms();
  const names = useMemo(
    () => new Map((programs.data?.items ?? []).map((program) => [program.id, program.name])),
    [programs.data],
  );
  return <ProgramNamesContext.Provider value={names}>{children}</ProgramNamesContext.Provider>;
}

/**
 * Recruiters and placement drives (M67, `m67.placement.read`).
 * Renders drives in server order; blocked recruiters carry a "Blocked" badge (managers only);
 * recruiter contact name and email appear only inside an opened drive.
 */
export function DrivesTab({
  canReadPrograms,
  canManage,
}: {
  readonly canReadPrograms: boolean;
  readonly canManage: boolean;
}) {
  const content = <DrivesContent canManage={canManage} />;
  return canReadPrograms ? <ProgramNamesProvider>{content}</ProgramNamesProvider> : content;
}

function DrivesContent({ canManage }: { readonly canManage: boolean }) {
  const t = useText();
  const online = useOnline();
  const [status, setStatus] = useState<PlacementDriveStatus | "">("");
  const [recruiterId, setRecruiterId] = useState("");
  const [openDriveId, setOpenDriveId] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);

  const recruiters = useRecruiters();
  const drives = usePlacementDrives({
    ...(status === "" ? {} : { status }),
    ...(recruiterId === "" ? {} : { recruiterId }),
  });

  const recruiterById = useMemo(
    () => new Map((recruiters.data?.items ?? []).map((row) => [row.id, row])),
    [recruiters.data],
  );

  const statusOptions = [
    { value: "", label: t("m67.filter.allStatuses") },
    ...PlacementDriveStatusSchema.options.map((value) => ({
      value,
      label: t(`m67.drive.status.${camel(value)}`),
    })),
  ];

  const recruiterOptions = [
    { value: "", label: t("m67.filter.allRecruiters") },
    ...(recruiters.data?.items ?? []).map((row) => ({ value: row.id, label: row.name })),
  ];

  const recruiterItems = recruiters.data?.items ?? [];
  const driveItems = drives.data?.items ?? null;

  return (
    <section className="space-y-6">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-section-title font-semibold">{t("m67.tab.drives")}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <RecruiterDialog onNotice={setNotice} />
            <AddDriveDialog recruiters={recruiterItems} onNotice={setNotice} />
            {canManage && !online && (
              <p className="text-body-sm text-text-secondary">{t("m67.action.offline")}</p>
            )}
          </div>
        </div>
        {notice && (
          <p role="status" className="text-body-sm text-text-secondary">
            {t(notice)}
          </p>
        )}
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m67.filter.status")}
              options={statusOptions}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as PlacementDriveStatus | "");
                setOpenDriveId(null);
              }}
            />
          </div>
          <div className="min-w-44 max-w-xs flex-1">
            <Select
              label={t("m67.filter.recruiter")}
              options={recruiterOptions}
              value={recruiterId}
              onChange={(event) => {
                setRecruiterId(event.target.value);
                setOpenDriveId(null);
              }}
            />
          </div>
        </div>
        {!driveItems ? (
          <TimeQueryState query={drives} />
        ) : driveItems.length === 0 ? (
          <EmptyState title={t("m67.drive.empty")} />
        ) : (
          <ul aria-label={t("m67.tab.drives")} className="space-y-3">
            {driveItems.map((drive) => {
              const open = openDriveId === drive.id;
              return (
                <DriveCard
                  key={drive.id}
                  drive={drive}
                  recruiter={recruiterById.get(drive.recruiterId)}
                  open={open}
                  onToggle={() => setOpenDriveId(open ? null : drive.id)}
                  onNotice={setNotice}
                />
              );
            })}
          </ul>
        )}
      </div>

      {recruiterItems.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-section-title font-semibold">{t("m67.recruiter.section")}</h3>
          <ul aria-label={t("m67.recruiter.section")} className="space-y-2">
            {recruiterItems.map((recruiter) => (
              <li key={recruiter.id} className={card}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-text-primary">{recruiter.name}</span>
                    <span className="text-body-sm text-text-secondary">{recruiter.sector}</span>
                    {recruiter.status === "blocked" && (
                      <Badge tone="danger">{t("m67.recruiter.blocked")}</Badge>
                    )}
                  </div>
                  <RecruiterActions recruiter={recruiter} onNotice={setNotice} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function DriveCard({
  drive,
  recruiter,
  open,
  onToggle,
  onNotice,
}: {
  readonly drive: PlacementDrive;
  readonly recruiter: Recruiter | undefined;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onNotice: (key: MessageKey) => void;
}) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const programNames = useContext(ProgramNamesContext);

  const ctcText = formatDriveCtc(drive, safeLocale, t);
  const programmes =
    drive.eligibility.programmeIds.length > 0
      ? drive.eligibility.programmeIds
          .map((id) => programNames.get(id) ?? t("m67.common.unknownProgramme"))
          .join(", ")
      : t("m67.common.none");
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

  return (
    <li className={card}>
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
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span>{t("m67.drive.eligibilityProgrammes", { programmes })}</span>
          <span>{t("m67.drive.eligibilityMinGrade", { value: minGrade })}</span>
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
