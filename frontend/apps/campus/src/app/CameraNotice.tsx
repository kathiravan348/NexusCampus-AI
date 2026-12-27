import type { CameraPlaceKind } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCameraNotice, useEntitlements } from "@nexus/services";

const PLACES_KEY = {
  entrance: "m92.notice.entrance",
  corridor: "m92.notice.corridor",
  outdoor: "m92.notice.outdoor",
  hall: "m92.notice.hall",
  classroom: "m92.notice.classroom",
  vehicle: "m92.notice.vehicle",
} as const satisfies Readonly<Record<CameraPlaceKind, MessageKey>>;

/**
 * Tells everybody at the school, families and learners too, in which kinds of places cameras are in use (NEX-868,
 * D349). It cannot be switched off and names no single camera, room or bus.
 */
export function CameraNotice() {
  const t = useText();
  const modules = useEntitlements();
  const on = modules.data?.items.some((row) => row.moduleId === "M92" && row.enabled) ?? false;
  const notice = useCameraNotice(on);
  if (!on || !notice.data?.campuses.length) return null;
  return (
    <section
      aria-labelledby="camera-notice"
      className="space-y-1 break-words rounded-lg border border-border-default p-4"
    >
      <h2 id="camera-notice" className="text-body font-semibold text-text-primary">
        {t("m92.notice.title")}
      </h2>
      <ul className="space-y-1">
        {notice.data.campuses.map((campus) => (
          <li key={campus.name}>
            <span className="font-medium">{campus.name}</span>
            {": "}
            {campus.places.map((place) => t(PLACES_KEY[place])).join(", ")}
          </li>
        ))}
      </ul>
      <p className="text-body-sm text-text-secondary">{t("m92.notice.body")}</p>
    </section>
  );
}
