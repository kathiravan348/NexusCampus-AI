import {
  PlacementApplicationStatusSchema,
  type PlacementApplicationStatus,
} from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { usePlacementApplications, usePlacementDrives } from "@nexus/services";
import { EmptyState, Select } from "@nexus/ui-core";
import { useMemo, useState } from "react";
import { Pager, pageOf, usePageState } from "../../app/Pager";
import { useOnline } from "../../app/RouteGuard";
import { camel } from "../m38/SupportPlanList";
import { TimeQueryState } from "../m49/StaffPicker";
import { ApplicationCard } from "./ApplicationCard";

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
  const applicationsFilter = {
    ...(driveId === "" ? {} : { driveId }),
    ...(status === "" ? {} : { status }),
  };
  const paging = usePageState(JSON.stringify(applicationsFilter));
  const applications = usePlacementApplications({ ...applicationsFilter, ...pageOf(paging) });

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
      <Pager state={paging} data={applications.data} loading={applications.isPlaceholderData} />
    </section>
  );
}
