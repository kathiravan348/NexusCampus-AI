import type { ReportCard } from "@nexus/contracts";
import { useText } from "@nexus/i18n";
import { useMoveReportCards } from "@nexus/services";
import { Button, Card } from "@nexus/ui-core";
import { ActionResult, useOnlineAction } from "../../app/OnlineAction";
import { CardPrints } from "./CardPrints";

const MOST = 100;

export interface ClassStepsProps {
  /** The cards on screen. */
  readonly cards: readonly ReportCard[];
  readonly canPublish: boolean;
  readonly canPrint: boolean;
}

/** Approve, publish or print the shown cards of a class in one step (NEX-813). */
export function ClassSteps({ cards, canPublish, canPrint }: ClassStepsProps) {
  const t = useText();
  const move = useMoveReportCards();
  const action = useOnlineAction();
  const idsOf = (...status: ReportCard["status"][]) =>
    cards.filter((card) => status.includes(card.status)).map((card) => card.id);
  const drafts = idsOf("draft");
  const approved = idsOf("approved");
  const papers = idsOf("approved", "published");
  const steps = canPublish
    ? ([
        ["approved", drafts, "m22.class.approve"],
        ["published", approved, "m22.class.publish"],
      ] as const)
    : [];
  if (drafts.length + papers.length === 0) return null;
  return (
    <Card title={t("m22.class.title")}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {steps.map(
            ([status, cardIds, label]) =>
              cardIds.length > 0 && (
                <Button
                  key={status}
                  variant="secondary"
                  disabled={action.disabled}
                  onClick={() =>
                    void action.run(() => move.mutateAsync({ cardIds, status }), "m22.action.saved")
                  }
                >
                  {t(label, { count: cardIds.length })}
                </Button>
              ),
          )}
        </div>
        {canPublish && approved.length > 0 && (
          <p className="text-body-sm text-text-secondary">{t("m22.class.publishHint")}</p>
        )}
        <ActionResult action={action} />
        {canPrint && papers.length > 0 && papers.length <= MOST && (
          <CardPrints of={{ cardIds: papers }} />
        )}
        {canPrint && papers.length > MOST && <p>{t("m22.class.tooMany", { count: MOST })}</p>}
      </div>
    </Card>
  );
}
