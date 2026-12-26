import type { Camera, CameraProblem, CameraRecorder } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { MoreRows, useFormats } from "../m80/shared";

/** Kinds of a camera; a recorder that does not answer has its own words. */
export const PROBLEM_KEY = {
  offline: "m92.problem.offline",
  sign_in: "m92.problem.signIn",
  clock: "m92.problem.clock",
  covered: "m92.problem.covered",
  gap: "m92.problem.gap",
} as const satisfies Readonly<Record<CameraProblem["kind"], MessageKey>>;

const HEALTH_KEY = {
  ok: "m92.health.ok",
  unreachable: "m92.health.unreachable",
  sign_in_refused: "m92.health.signIn",
} as const;
const REPORTS = ["clock", "signal", "picture", "recording"] as const;
/** As the worker counts it (D348). */
const CLOCK_WRONG_SECONDS = 60;

/** How a recorder is, and what it does not tell: unknown is never shown as fine. */
export function RecorderHealth({ recorder }: { readonly recorder: CameraRecorder }) {
  const t = useText();
  const { time, number } = useFormats();
  const { health, checkedAt, clockOffsetSeconds: offset } = recorder;
  const quiet = "text-body-sm text-text-secondary";
  if (!recorder.active) return null;
  if (health === null || checkedAt === null)
    return (
      <p className={quiet}>
        {t(recorder.accessSaved ? "m92.health.notChecked" : "m92.recorder.missing")}
      </p>
    );
  const silent = REPORTS.filter((item) => !recorder.reports.includes(item));
  return (
    <div className={quiet}>
      <p>{t(HEALTH_KEY[health], { time: time(checkedAt) })}</p>
      {offset !== null && Math.abs(offset) >= CLOCK_WRONG_SECONDS && (
        <p>
          {t(offset > 0 ? "m92.health.ahead" : "m92.health.behind", {
            minutes: number(Math.round(Math.abs(offset) / 60)),
          })}
        </p>
      )}
      {health === "ok" && silent.length > 0 && (
        <p>
          {t("m92.health.silent", {
            list: silent.map((item) => t(`m92.health.report.${item}`)).join(", "),
          })}
        </p>
      )}
    </div>
  );
}

export function Problems({
  page,
  recorders,
  cameras,
}: {
  readonly page: { readonly items: readonly CameraProblem[]; readonly total: number };
  readonly recorders: readonly CameraRecorder[];
  readonly cameras: readonly Camera[];
}) {
  const t = useText();
  const { time } = useFormats();
  const open = page.items.filter((problem) => problem.endedAt === null);
  const earlier = page.items.filter((problem) => problem.endedAt !== null);
  const rows = (list: readonly CameraProblem[], labelledBy: string) => (
    <ul aria-labelledby={labelledBy} className="divide-y divide-border-default">
      {list.map((problem) => {
        const recorder = recorders.find((row) => row.id === problem.recorderId)?.name;
        const camera = cameras.find((row) => row.id === problem.cameraId)?.name;
        const recorderOffline = problem.cameraId === null && problem.kind === "offline";
        return (
          <li key={problem.id} className="min-w-0 break-words py-2">
            <p className="font-medium text-text-primary">
              {t(recorderOffline ? "m92.problem.recorderOffline" : PROBLEM_KEY[problem.kind])}
            </p>
            <p>{[camera, recorder].filter((name) => name !== undefined).join(" · ")}</p>
            <p className="text-body-sm text-text-secondary">
              {problem.endedAt === null
                ? t("m92.problem.since", { time: time(problem.startedAt) })
                : t("m92.problem.period", {
                    from: time(problem.startedAt),
                    to: time(problem.endedAt),
                  })}
            </p>
          </li>
        );
      })}
    </ul>
  );
  return (
    <section aria-labelledby="camera-problems" className="space-y-2">
      <h2 id="camera-problems" className="text-section-title font-semibold">
        {t("m92.problem.now")}
      </h2>
      {open.length === 0 ? <p>{t("m92.problem.none")}</p> : rows(open, "camera-problems")}
      {earlier.length > 0 && (
        <details>
          <summary
            id="camera-problems-earlier"
            className="min-h-11 cursor-pointer py-2.5 font-medium"
          >
            {t("m92.problem.earlier")}
          </summary>
          {rows(earlier, "camera-problems-earlier")}
        </details>
      )}
      <MoreRows page={page} />
    </section>
  );
}
