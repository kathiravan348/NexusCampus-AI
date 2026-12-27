import type { CameraIncident, CameraIncidentCamera } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { useCameraIncidents, useCheckCameraIncident } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { useRuntime } from "../../app/TenantRuntime";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, MoreRows, useFormats } from "../m80/shared";
import { PROBLEM_KEY } from "./Health";

const KIND_KEY = {
  bus_sos: "m92.incident.kind.busSos",
  gate_refusal: "m92.incident.kind.gateRefusal",
} as const satisfies Readonly<Record<CameraIncident["kind"], MessageKey>>;

/** From an incident to the right moment on the recorder (NEX-870, D351). No video is shown here. */
export function Incidents() {
  const t = useText();
  const incidents = useCameraIncidents();
  if (!incidents.data) return <TimeQueryState query={incidents} />;
  return (
    <section aria-labelledby="camera-incidents" className="space-y-3">
      <h2 id="camera-incidents" className="text-section-title font-semibold">
        {t("m92.incident.title")}
      </h2>
      <p className="text-body text-text-secondary">{t("m92.incident.intro")}</p>
      <p className="text-body text-text-secondary">{t("m92.incident.soon")}</p>
      {incidents.data.items.length === 0 ? (
        <EmptyState title={t("m92.incident.empty")} />
      ) : (
        <ul aria-labelledby="camera-incidents" className="space-y-3">
          {incidents.data.items.map((row) => (
            <IncidentCard key={`${row.kind}:${row.id}`} incident={row} />
          ))}
        </ul>
      )}
      <MoreRows page={incidents.data} />
    </section>
  );
}

/** Seconds count here: a gate shows many people in one minute. */
function useExactTime() {
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  return (value: Date) => formatDateTime(value, { locale: safe, timeZone, seconds: true });
}

function IncidentCard({ incident }: { readonly incident: CameraIncident }) {
  const t = useText();
  const exact = useExactTime();
  const place = [incident.placeName, incident.vehiclePlate].filter((name) => name !== null);
  return (
    <li className={card}>
      <h3 className="font-semibold text-text-primary">{t(KIND_KEY[incident.kind])}</h3>
      <p>{place.join(" · ")}</p>
      <p>{t("m92.incident.at", { time: exact(new Date(incident.at)) })}</p>
      {incident.kind === "bus_sos" && (
        <p className="text-body-sm text-text-secondary">{t("m92.incident.phoneTime")}</p>
      )}
      {incident.cameras.length === 0 ? (
        <p>{t("m92.incident.noCamera")}</p>
      ) : (
        <ul className="divide-y divide-border-default">
          {incident.cameras.map((camera) => (
            <CameraMoment key={camera.id} incident={incident} camera={camera} />
          ))}
        </ul>
      )}
    </li>
  );
}

function CameraMoment({
  incident,
  camera,
}: {
  readonly incident: CameraIncident;
  readonly camera: CameraIncidentCamera;
}) {
  const t = useText();
  const { number, time } = useFormats();
  const exact = useExactTime();
  const save = useCheckCameraIncident();
  const action = useOnlineAction();
  const offset = camera.clockOffsetSeconds ?? 0;
  const certain = camera.clock === "known";
  const moment = Date.parse(incident.at) + (certain ? offset * 1000 : 0);
  const away = Math.abs(offset);
  const say = (result: "found" | "not_found") =>
    void action.run(
      () =>
        save.mutateAsync({
          incidentKind: incident.kind,
          incidentId: incident.id,
          cameraId: camera.id,
          result,
        }),
      "m92.incident.saved",
    );
  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="font-semibold text-text-primary">{camera.name}</h4>
        {!camera.active && <Badge tone="neutral">{t("m92.list.off")}</Badge>}
      </div>
      <p className="text-body-sm text-text-secondary">
        {camera.recorderName}
        {" · "}
        {t("m92.camera.channelNumber", { number: number(camera.channel) })}
      </p>
      <p className="font-medium text-text-primary">
        {t(certain ? "m92.incident.lookAt" : "m92.incident.around", {
          time: exact(new Date(moment)),
        })}
      </p>
      {certain ? (
        away > 0 && (
          <p className="text-body-sm text-text-secondary">
            {t(offset > 0 ? "m92.incident.clock.ahead" : "m92.incident.clock.behind", {
              minutes: number(Math.floor(away / 60)),
              seconds: number(away % 60),
            })}
          </p>
        )
      ) : (
        <p className="text-body-sm text-warning-text">
          {t(
            camera.clock === "changed"
              ? "m92.incident.clock.changed"
              : "m92.incident.clock.unknown",
          )}
        </p>
      )}
      {camera.problems.length > 0 && (
        <p className="text-body-sm text-warning-text">
          {t("m92.incident.wrong", {
            list: camera.problems.map((kind) => t(PROBLEM_KEY[kind])).join(", "),
          })}
        </p>
      )}
      {camera.check && (
        <p>
          {t(
            camera.check.result === "found" ? "m92.incident.wasFound" : "m92.incident.wasNotFound",
            { name: camera.check.checkedByName, time: time(camera.check.checkedAt) },
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(["found", "not_found"] as const).map((result) => (
          <Button
            key={result}
            type="button"
            variant="secondary"
            className="min-h-11"
            disabled={action.disabled}
            aria-label={t(result === "found" ? "m92.incident.foundOn" : "m92.incident.notFoundOn", {
              camera: camera.name,
            })}
            onClick={() => say(result)}
          >
            {t(result === "found" ? "m92.incident.found" : "m92.incident.notFound")}
          </Button>
        ))}
      </div>
      <ActionResult action={action} />
    </li>
  );
}
