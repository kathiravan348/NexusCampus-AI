import { useText } from "@nexus/i18n";
import { useChildrenHome } from "@nexus/services";
import { AttentionBlock } from "../../app/NeedsAttention";
import { FigureList } from "../../app/FigureList";
import { ChildLeave } from "./ChildLeave";

/** What waits and the first figures for one child, or for the learner (NEX-857). */
export function ChildHome({
  learnerId,
  mayAsk = true,
}: {
  readonly learnerId: string | undefined;
  /** False for a learner under age on their own home: the family asks for leave (D345). */
  readonly mayAsk?: boolean;
}) {
  const t = useText();
  const home = useChildrenHome();
  const child = home.data?.children.find((row) => row.learnerId === learnerId);
  if (home.data === undefined || child === undefined) return null;

  return (
    <div className="space-y-6">
      {child.checked.length > 0 && (
        <AttentionBlock
          entries={child.waiting}
          generatedAt={home.data.generatedAt}
          failed={home.isError}
        />
      )}
      {child.figures.length > 0 && (
        <section aria-labelledby="child-figures" className="space-y-3">
          <h2 id="child-figures" className="text-section-title font-semibold text-text-primary">
            {t("m25.child.figures")}
          </h2>
          <FigureList figures={child.figures} />
        </section>
      )}
      {child.checked.includes("leaveWaiting") && (
        <ChildLeave key={child.learnerId} learnerId={child.learnerId} mayAsk={mayAsk} />
      )}
    </div>
  );
}
