import type { Camera, CameraPlaces, CameraProblem, CameraRecorder } from "@nexus/contracts";
import { getDirection, useText } from "@nexus/i18n";
import {
  useCameraPlaces,
  useCameraProblems,
  useCameraRecorders,
  useCameras,
  useMe,
  useServices,
} from "@nexus/services";
import { Badge, EmptyState, Tabs } from "@nexus/ui-core";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { useRuntime } from "../../app/TenantRuntime";
import { Forbidden } from "../../pages/Forbidden";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, MoreRows, useFormats } from "../m80/shared";
import { AddCamera, ChangeCamera, PLACE_KEY } from "./CameraForms";
import { PROBLEM_KEY, Problems, RecorderHealth } from "./Health";
import { Incidents } from "./Incidents";
import { AddRecorder, ChangeRecorder } from "./RecorderForms";
import { Viewers } from "./Viewers";
import { Viewings } from "./Viewings";

/**
 * M92 recorders and cameras by place (NEX-866, D346, D347). No picture and no address is shown here. L0: where the
 * cameras of a school are stays off the device.
 */
export function CamerasPage() {
  const t = useText();
  const me = useMe();
  const { locale } = useRuntime();
  const { scope } = useServices();
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get("part") ?? "cameras");
  if (!me.data) return <TimeQueryState query={me} />;
  const { permissions } = me.data;
  const manage = permissions.includes("m92.cameras.manage");
  const items = [
    ...(manage || permissions.includes("m92.cameras.read")
      ? [
          {
            value: "cameras",
            label: t("m92.tab.cameras"),
            content: <Recorders manage={manage} />,
          },
        ]
      : []),
    ...(permissions.includes("m92.cameras.read") &&
    (permissions.includes("m60.visitor.read") || permissions.includes("m85.emergency.manage"))
      ? [{ value: "incidents", label: t("m92.incident.title"), content: <Incidents /> }]
      : []),
    ...(permissions.includes("m92.viewers.manage")
      ? [{ value: "viewers", label: t("m92.viewer.title"), content: <Viewers /> }]
      : []),
    ...(permissions.includes("m92.viewings.read")
      ? [{ value: "viewings", label: t("m92.viewing.title"), content: <Viewings /> }]
      : []),
  ];
  if (!items[0]) return <Forbidden />;
  return (
    <div className="min-w-0 space-y-4">
      <header className="space-y-1">
        <h1 className="text-page-title font-semibold text-text-primary">{t("m92.nav.title")}</h1>
        <p className="text-body text-text-secondary">{t("m92.page.intro")}</p>
        <p className="text-body text-text-secondary">{t("m92.page.private")}</p>
      </header>
      <Tabs
        key={scope ? `${scope.tenantId}:${scope.userId}` : undefined}
        ariaLabel={t("m92.nav.title")}
        className="[&_[role=tab]]:min-h-11 [&_[role=tab]]:min-w-11 [&_[role=tablist]]:h-auto [&_[role=tablist]]:flex-wrap"
        dir={getDirection(locale)}
        value={items.some((item) => item.value === tab) ? tab : items[0].value}
        onValueChange={setTab}
        items={items}
      />
    </div>
  );
}

function Recorders({ manage }: { readonly manage: boolean }) {
  const t = useText();
  const recorders = useCameraRecorders();
  const cameras = useCameras();
  const places = useCameraPlaces();
  const problems = useCameraProblems();
  const waiting = [recorders, cameras, places, problems].find((query) => !query.data);
  if (waiting || !recorders.data || !cameras.data || !places.data || !problems.data)
    return <TimeQueryState query={waiting ?? recorders} />;
  const rows = recorders.data.items;
  const all = cameras.data.items;
  const names = places.data;
  const open = problems.data.items.filter((problem) => problem.endedAt === null);
  return (
    <div className="space-y-6">
      <Problems page={problems.data} recorders={rows} cameras={all} />
      <section aria-labelledby="camera-recorders" className="space-y-4">
        <h2 id="camera-recorders" className="text-section-title font-semibold">
          {t("m92.recorder.list")}
        </h2>
        {manage && <AddRecorder campuses={names.campuses} />}
        {rows.length === 0 ? (
          <EmptyState title={t("m92.recorder.empty")} />
        ) : (
          <ul aria-labelledby="camera-recorders" className="space-y-3">
            {rows.map((row) => (
              <RecorderCard
                key={row.id}
                recorder={row}
                cameras={all.filter((camera) => camera.recorderId === row.id)}
                problems={open}
                places={names}
                manage={manage}
              />
            ))}
          </ul>
        )}
        <MoreRows page={recorders.data} />
        <MoreRows page={cameras.data} />
      </section>
    </div>
  );
}

function State({ active }: { readonly active: boolean }) {
  const t = useText();
  return (
    <Badge tone={active ? "success" : "neutral"}>
      {t(active ? "m92.list.inUse" : "m92.list.off")}
    </Badge>
  );
}

function RecorderCard({
  recorder,
  cameras,
  problems,
  places,
  manage,
}: {
  readonly recorder: CameraRecorder;
  readonly cameras: readonly Camera[];
  readonly problems: readonly CameraProblem[];
  readonly places: CameraPlaces;
  readonly manage: boolean;
}) {
  const t = useText();
  const campus = places.campuses.find((row) => row.id === recorder.campusId);
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-text-primary">{recorder.name}</h3>
        <State active={recorder.active} />
      </div>
      {campus && <p className="text-body-sm text-text-secondary">{campus.name}</p>}
      <RecorderHealth recorder={recorder} />
      {cameras.length === 0 ? (
        <p>{t("m92.camera.empty")}</p>
      ) : (
        <ul
          aria-label={t("m92.camera.listOf", { name: recorder.name })}
          className="divide-y divide-border-default"
        >
          {cameras.map((camera) => (
            <CameraRow
              key={camera.id}
              camera={camera}
              problems={problems.filter((problem) => problem.cameraId === camera.id)}
              places={places}
              manage={manage}
            />
          ))}
        </ul>
      )}
      {manage && (
        <div className="flex flex-wrap gap-2">
          {recorder.active && <AddCamera recorder={recorder} places={places} />}
          <ChangeRecorder recorder={recorder} />
        </div>
      )}
    </li>
  );
}

function CameraRow({
  camera,
  problems,
  places,
  manage,
}: {
  readonly camera: Camera;
  readonly problems: readonly CameraProblem[];
  readonly places: CameraPlaces;
  readonly manage: boolean;
}) {
  const t = useText();
  const { number } = useFormats();
  const where =
    places.rooms.find((room) => room.id === camera.placeId)?.name ??
    places.vehicles.find((vehicle) => vehicle.id === camera.placeId)?.plate;
  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold text-text-primary">{camera.name}</h4>
        <State active={camera.active} />
        {problems.map((problem) => (
          <Badge key={problem.id} tone="warning">
            {t(PROBLEM_KEY[problem.kind])}
          </Badge>
        ))}
      </div>
      <p>{t(PLACE_KEY[camera.placeKind])}</p>
      {where !== undefined && <p>{where}</p>}
      <p className="text-body-sm text-text-secondary">
        {t("m92.camera.channelNumber", { number: number(camera.channel) })}
      </p>
      {manage && <ChangeCamera camera={camera} />}
    </li>
  );
}

export default CamerasPage;
