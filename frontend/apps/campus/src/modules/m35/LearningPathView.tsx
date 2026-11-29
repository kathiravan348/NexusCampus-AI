import { useText } from "@nexus/i18n";
import { useLearningPaths } from "@nexus/services";
import { Badge, EmptyState } from "@nexus/ui-core";
import { LearnerPicker, LoadState, readFailed } from "./MasteryList";

function Paths({ spaceId, learnerId }: { spaceId: string; learnerId: string | null }) {
  const query = useLearningPaths(learnerId);
  const t = useText();
  if (!query.data || readFailed(query))
    return <LoadState {...(query.isError && { retry: query.refetch })} />;
  const paths = query.data.items.filter((p) => p.courseSpaceId === spaceId);
  if (!paths.length) return <EmptyState title={t("m35.paths.empty")} />;
  return (
    <div className="space-y-4">
      {paths.map((path) => (
        <section key={path.id} className="space-y-2 rounded-md border border-border-default p-3">
          <h2 className="font-semibold">
            {t(path.source === "adaptive" ? "m35.paths.adaptive" : "m35.paths.assigned")}{" "}
            {path.source === "adaptive" && <Badge tone="info">{t("m35.page.ai")}</Badge>}
          </h2>
          <ol className="list-decimal space-y-3 ps-6">
            {[...path.steps]
              .sort((a, b) => a.order - b.order)
              .map((step) => (
                <li key={step.id}>
                  <span className="font-medium">
                    {t(
                      step.kind === "live_session"
                        ? "m35.kind.liveSession"
                        : `m35.kind.${step.kind}`,
                    )}
                  </span>{" "}
                  <Badge tone="neutral">{t(`m35.status.${step.status}`)}</Badge>
                  <p className="break-words">{step.reason}</p>
                </li>
              ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

function StaffPaths({ spaceId }: { spaceId: string }) {
  const all = useLearningPaths();
  const t = useText();
  if (!all.data || readFailed(all))
    return <LoadState {...(all.isError && { retry: all.refetch })} />;
  const ids = [
    ...new Set(all.data.items.filter((p) => p.courseSpaceId === spaceId).map((p) => p.learnerId)),
  ];
  if (!ids.length) return <EmptyState title={t("m35.paths.empty")} />;
  return (
    <LearnerPicker ids={ids}>{(id) => <Paths spaceId={spaceId} learnerId={id} />}</LearnerPicker>
  );
}

export function LearningPathView({ spaceId, staff }: { spaceId: string; staff: boolean }) {
  return staff ? <StaffPaths spaceId={spaceId} /> : <Paths spaceId={spaceId} learnerId={null} />;
}
