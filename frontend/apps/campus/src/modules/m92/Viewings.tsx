import type { CameraViewingEnd } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { useCameraViewings } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { TimeQueryState } from "../m49/StaffPicker";
import { card, MoreRows, useFormats } from "../m80/shared";

const END_KEY = {
  closed: "m92.viewing.end.closed",
  access_ended: "m92.viewing.end.accessEnded",
  hours_over: "m92.viewing.end.hoursOver",
  lost: "m92.viewing.end.lost",
} as const satisfies Readonly<Record<CameraViewingEnd, MessageKey>>;

/** The log for the administrator (NEX-869, D350): who watched which camera, and when. */
export function Viewings() {
  const t = useText();
  const { time } = useFormats();
  const log = useCameraViewings();
  if (!log.data) return <TimeQueryState query={log} />;
  return (
    <section aria-labelledby="camera-viewings" className="space-y-3">
      <h2 id="camera-viewings" className="text-section-title font-semibold">
        {t("m92.viewing.title")}
      </h2>
      <p className="text-body text-text-secondary">{t("m92.viewing.intro")}</p>
      {log.data.items.length === 0 ? (
        <EmptyState title={t("m92.viewing.empty")} />
      ) : (
        <ul aria-labelledby="camera-viewings" className="space-y-3">
          {log.data.items.map((row) => (
            <li key={row.id} className={card}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-text-primary">{row.staffName}</h3>
                {row.endedAt === null && <Badge tone="warning">{t("m92.viewing.now")}</Badge>}
              </div>
              <p>{row.cameraName}</p>
              <p className="text-body-sm text-text-secondary">
                {t("m92.viewing.startedAt", { time: time(row.startedAt) })}
              </p>
              {row.endedAt !== null && row.endReason !== null && (
                <p className="text-body-sm text-text-secondary">
                  {t("m92.viewing.endedAt", { time: time(row.endedAt) })}
                  {" · "}
                  {t(END_KEY[row.endReason])}
                </p>
              )}
              {row.endedAt !== null && row.connectedAt === null && (
                <p className="text-body-sm text-text-secondary">{t("m92.viewing.noPicture")}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      <MoreRows page={log.data} />
    </section>
  );
}
