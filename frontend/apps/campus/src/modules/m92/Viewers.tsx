import type { CameraViewerChoices, CameraViewerEntry } from "@nexus/contracts";
import { formatDate, useText } from "@nexus/i18n";
import {
  useCameraViewerChoices,
  useCameraViewers,
  useEndCameraViewer,
  useLockClassrooms,
} from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, MoreRows, useFormats } from "../m80/shared";
import { useFormatLocale } from "../m74/shared";
import { ChooseViewer, OpenClassrooms, WEEKDAY_KEY } from "./ViewerForms";

/** Who may watch (NEX-868, D349): people chosen by name. Classrooms stay locked until the school confirms its rules. */
export function Viewers() {
  const t = useText();
  const viewers = useCameraViewers();
  const choices = useCameraViewerChoices();
  if (!viewers.data || !choices.data)
    return <TimeQueryState query={viewers.data ? choices : viewers} />;
  const inForce = viewers.data.items.filter((row) => row.endedAt === null);
  const earlier = viewers.data.items.filter((row) => row.endedAt !== null);
  const rows = (items: readonly CameraViewerEntry[], label: string) => (
    <ul aria-labelledby={label} className="space-y-3">
      {items.map((row) => (
        <ViewerCard key={row.id} viewer={row} choices={choices.data} />
      ))}
    </ul>
  );
  return (
    <div className="space-y-6">
      <p className="text-body text-text-secondary">{t("m92.viewer.intro")}</p>
      <section aria-labelledby="camera-classrooms" className="space-y-3">
        <h2 id="camera-classrooms" className="text-section-title font-semibold">
          {t("m92.classroom.title")}
        </h2>
        <ul aria-labelledby="camera-classrooms" className="space-y-3">
          {choices.data.institutions.map((school) => (
            <Classrooms key={school.id} school={school} />
          ))}
        </ul>
      </section>
      <section aria-labelledby="camera-viewers" className="space-y-3">
        <h2 id="camera-viewers" className="text-section-title font-semibold">
          {t("m92.viewer.title")}
        </h2>
        <ChooseViewer choices={choices.data} />
        {inForce.length === 0 ? (
          <EmptyState title={t("m92.viewer.empty")} />
        ) : (
          rows(inForce, "camera-viewers")
        )}
        {earlier.length > 0 && (
          <details>
            <summary
              id="camera-viewers-earlier"
              className="min-h-11 cursor-pointer py-2.5 font-medium"
            >
              {t("m92.viewer.earlier")}
            </summary>
            {rows(earlier, "camera-viewers-earlier")}
          </details>
        )}
        <MoreRows page={viewers.data} />
      </section>
    </div>
  );
}

function Classrooms({ school }: { readonly school: CameraViewerChoices["institutions"][number] }) {
  const t = useText();
  const { time } = useFormats();
  const action = useOnlineAction();
  const lock = useLockClassrooms();
  const { rule } = school;
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{school.name}</h3>
        <Badge tone={rule ? "success" : "neutral"}>
          {t(rule ? "m92.classroom.open" : "m92.classroom.locked")}
        </Badge>
      </div>
      {rule ? (
        <>
          <p>{rule.basis}</p>
          <p className="text-body-sm text-text-secondary">
            {t("m92.classroom.confirmedBy", {
              name: school.confirmedByName ?? "",
              time: time(rule.confirmedAt),
            })}
          </p>
        </>
      ) : (
        <p>{t("m92.classroom.lockedBody")}</p>
      )}
      {!school.mayChange && (
        <p className="text-body-sm text-text-secondary">{t("m92.classroom.wholeSchool")}</p>
      )}
      {school.mayChange && !rule && <OpenClassrooms action={action} school={school} />}
      {school.mayChange && rule && (
        <ConfirmButton
          action={action}
          danger
          label={t("m92.classroom.lock")}
          title={t("m92.classroom.lockTitle", { name: school.name })}
          description={t("m92.classroom.lockBody")}
          onConfirm={() => action.run(() => lock.mutateAsync(rule.id), "m92.classroom.lockDone")}
        />
      )}
      <ActionResult action={action} />
    </li>
  );
}

function ViewerCard({
  viewer,
  choices,
}: {
  readonly viewer: CameraViewerEntry;
  readonly choices: CameraViewerChoices;
}) {
  const t = useText();
  const { time } = useFormats();
  const { timeZone } = useRuntime();
  const { locale } = useFormatLocale();
  const action = useOnlineAction();
  const end = useEndCameraViewer();
  const day = (value: string) => formatDate(value, { locale });
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(new Date());
  const state = viewer.endedAt
    ? "ended"
    : !viewer.qualifies
      ? "stopped"
      : viewer.to < today
        ? "over"
        : viewer.from > today
          ? "later"
          : "active";
  const cameras = viewer.cameraIds.map(
    (id) => choices.cameras.find((camera) => camera.id === id)?.name ?? id,
  );
  const campus = choices.campuses.find((row) => row.id === viewer.campusId);
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{viewer.staffName}</h3>
        <Badge tone={state === "active" ? "success" : state === "stopped" ? "warning" : "neutral"}>
          {t(`m92.viewer.state.${state}`)}
        </Badge>
      </div>
      {state === "stopped" && <p>{t("m92.viewer.stoppedBody")}</p>}
      {campus && <p className="text-body-sm text-text-secondary">{campus.name}</p>}
      <p>{cameras.join(", ")}</p>
      <p>
        {viewer.weekdays.map((weekday) => t(WEEKDAY_KEY[weekday - 1]!)).join(", ")}{" "}
        <span dir="ltr" className="whitespace-nowrap">
          {viewer.startTime}–{viewer.endTime}
        </span>
      </p>
      <p>{t("m92.viewer.days", { from: day(viewer.from), to: day(viewer.to) })}</p>
      <p className="text-body-sm text-text-secondary">
        {viewer.endedAt
          ? t("m92.viewer.endedAt", { time: time(viewer.endedAt) })
          : t("m92.viewer.chosenBy", {
              name: viewer.chosenByName,
              time: time(viewer.createdAt),
            })}
      </p>
      {!viewer.endedAt && (
        <ConfirmButton
          action={action}
          danger
          label={t("m92.viewer.end")}
          title={t("m92.viewer.endTitle", { name: viewer.staffName })}
          description={t("m92.viewer.endBody")}
          onConfirm={() => action.run(() => end.mutateAsync(viewer.id), "m92.viewer.endDone")}
        />
      )}
      <ActionResult action={action} />
    </li>
  );
}
