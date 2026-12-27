import type { CameraAccess } from "@nexus/contracts";
import { formatDate, useText } from "@nexus/i18n";
import { useCameraAccess } from "@nexus/services";
import { Badge, Button, EmptyState } from "@nexus/ui-core";
import { useState } from "react";
import { TimeQueryState } from "../m49/StaffPicker";
import { card } from "../m80/shared";
import { useFormatLocale } from "../m74/shared";
import { LivePicture } from "./LivePicture";
import { WEEKDAY_KEY } from "./ViewerForms";

type Choice = CameraAccess["choices"][number];
type Camera = Choice["cameras"][number];

/** For staff who were chosen by name: the live picture of one camera at a time (NEX-869, D350). */
export function WatchPage() {
  const t = useText();
  const access = useCameraAccess();
  const [open, setOpen] = useState<{ readonly camera: Camera; readonly turn: number }>();
  const watch = (camera: Camera) => setOpen({ camera, turn: (open?.turn ?? 0) + 1 });
  const heading = (
    <header className="space-y-1">
      <h1 className="text-page-title font-semibold text-text-primary">{t("m92.watch.title")}</h1>
      <p className="text-body text-text-secondary">{t("m92.watch.intro")}</p>
      <p className="text-body text-text-secondary">{t("m92.watch.network")}</p>
    </header>
  );
  if (!access.data)
    return (
      <div className="min-w-0 space-y-4">
        {heading}
        <TimeQueryState query={access} />
      </div>
    );
  const { ready, choices } = access.data;
  return (
    <div className="min-w-0 space-y-6">
      {heading}
      {choices.length > 0 && !ready && <p role="status">{t("m92.watch.notReady")}</p>}
      {open && (
        <section aria-labelledby="live-picture" className="space-y-3">
          <h2 id="live-picture" className="text-section-title font-semibold">
            {open.camera.name}
          </h2>
          <LivePicture
            key={`${open.camera.id}:${open.turn}`}
            camera={open.camera}
            onStop={() => setOpen(undefined)}
            onAgain={() => watch(open.camera)}
            onEnd={() => void access.refetch()}
          />
        </section>
      )}
      {choices.length === 0 ? (
        <EmptyState title={t("m92.watch.none")} description={t("m92.watch.noneBody")} />
      ) : (
        <ul aria-label={t("m92.watch.summary")} className="space-y-3">
          {choices.map((choice) => (
            <ChoiceCard key={choice.id} choice={choice} ready={ready} onWatch={watch} />
          ))}
        </ul>
      )}
    </div>
  );
}

function ChoiceCard({
  choice,
  ready,
  onWatch,
}: {
  readonly choice: Choice;
  readonly ready: boolean;
  readonly onWatch: (camera: Camera) => void;
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const day = (value: string) => formatDate(value, { locale });
  return (
    <li className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold text-text-primary">{choice.campusName}</h2>
        <Badge
          tone={
            choice.state === "now" ? "success" : choice.state === "stopped" ? "warning" : "neutral"
          }
        >
          {t(`m92.watch.state.${choice.state}`)}
        </Badge>
      </div>
      {choice.state === "stopped" && <p>{t("m92.watch.stoppedBody")}</p>}
      <p>
        {choice.weekdays.map((weekday) => t(WEEKDAY_KEY[weekday - 1]!)).join(", ")}{" "}
        <span dir="ltr" className="whitespace-nowrap">
          {choice.startTime}–{choice.endTime}
        </span>
      </p>
      <p className="text-body-sm text-text-secondary">
        {t("m92.viewer.days", { from: day(choice.from), to: day(choice.to) })}
      </p>
      {choice.cameras.length === 0 && <p>{t("m92.watch.noCameras")}</p>}
      <ul className="flex flex-wrap gap-2">
        {choice.cameras.map((camera) => (
          <li key={camera.id}>
            {choice.state === "now" && ready ? (
              <Button
                type="button"
                variant="secondary"
                className="h-auto min-h-11 whitespace-normal text-start"
                onClick={() => onWatch(camera)}
              >
                {t("m92.watch.open", { camera: camera.name })}
              </Button>
            ) : (
              <span className="inline-flex min-h-11 items-center rounded-md border border-border-default px-3">
                {camera.name}
              </span>
            )}
          </li>
        ))}
      </ul>
    </li>
  );
}

export default WatchPage;
