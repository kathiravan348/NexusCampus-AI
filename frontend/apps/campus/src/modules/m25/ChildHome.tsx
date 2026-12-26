import { useText } from "@nexus/i18n";
import { useChildrenHome } from "@nexus/services";
import { AttentionBlock } from "../../app/NeedsAttention";
import { FigureList } from "../../app/FigureList";

/** What waits and the first figures for one child, or for the learner (NEX-857). */
export function ChildHome({ learnerId }: { readonly learnerId: string | undefined }) {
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
    </div>
  );
}
