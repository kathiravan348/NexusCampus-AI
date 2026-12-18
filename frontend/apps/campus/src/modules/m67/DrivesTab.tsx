import { PlacementDriveStatusSchema, type PlacementDriveStatus } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  usePlacementApplications,
  usePlacementDrives,
  usePrograms,
  useRecruiters,
} from "@nexus/services";
import { Badge, EmptyState, Select } from "@nexus/ui-core";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { useHasLearnerRole, useM67Permission } from "./actionError";
import { DriveCard } from "./DriveCard";
import { AddDriveDialog } from "./DriveDialogs";
import { RecruiterActions, RecruiterDialog } from "./RecruiterDialog";

export const card = "min-w-0 space-y-2 break-words rounded-lg border border-border-default p-3";

const EMPTY_PROGRAMS = new Map<string, string>();
const ProgramNamesContext = createContext<ReadonlyMap<string, string>>(EMPTY_PROGRAMS);
const AppliedDrivesContext = createContext<ReadonlySet<string> | null>(null);

function ProgramNamesProvider({ children }: { readonly children: ReactNode }) {
  const programs = usePrograms();
  const names = useMemo(
    () => new Map((programs.data?.items ?? []).map((program) => [program.id, program.name])),
    [programs.data],
  );
  return <ProgramNamesContext.Provider value={names}>{children}</ProgramNamesContext.Provider>;
}

/** Loads the signed-in learner's own applications only when the viewer can apply. */
function LearnerAppliedDrivesProvider({ children }: { readonly children: ReactNode }) {
  const applications = usePlacementApplications();
  const applied = useMemo(
    () => (applications.data ? new Set(applications.data.items.map((row) => row.driveId)) : null),
    [applications.data],
  );
  return <AppliedDrivesContext.Provider value={applied}>{children}</AppliedDrivesContext.Provider>;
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
  const canSubmit = useM67Permission("m67.application.submit");
  const hasLearner = useHasLearnerRole();
  const canApply = canSubmit && hasLearner && !canManage;

  let content: ReactNode = <DrivesContent canManage={canManage} canApply={canApply} />;
  if (canApply) content = <LearnerAppliedDrivesProvider>{content}</LearnerAppliedDrivesProvider>;
  return canReadPrograms ? <ProgramNamesProvider>{content}</ProgramNamesProvider> : content;
}

function DrivesContent({
  canManage,
  canApply,
}: {
  readonly canManage: boolean;
  readonly canApply: boolean;
}) {
  const t = useText();
  const online = useOnline();
  const programNames = useContext(ProgramNamesContext);
  const appliedDriveIds = useContext(AppliedDrivesContext);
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
            {(canManage || canApply) && !online && (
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
                  programNames={programNames}
                  open={open}
                  alreadyApplied={appliedDriveIds === null || appliedDriveIds.has(drive.id)}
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
