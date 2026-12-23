import {
  canCorrectStatement,
  RoyaltyCorrectionInputSchema,
  royaltyOf,
  type FranchiseAgreement,
  type RoyaltyStatement,
} from "@nexus/contracts";
import { formatMoney, useText } from "@nexus/i18n";
import { useCorrectRoyaltyStatement, useIssueRoyaltyStatement } from "@nexus/services";
import { Input } from "@nexus/ui-core";
import { useState } from "react";
import { ActionResult, ConfirmButton, useOnlineAction } from "../../app/OnlineAction";
import { formatMinorInput, parseMajorToMinor } from "../m54/actionError";
import { useFormatLocale } from "./shared";

/** Issue a draft, or replace a sent statement by a new one (D261). Mounted only with `m73.franchise.manage`. */
export function StatementActions({
  statement,
  agreement,
  statements,
}: {
  readonly statement: RoyaltyStatement;
  readonly agreement: FranchiseAgreement;
  readonly statements: readonly RoyaltyStatement[];
}) {
  const t = useText();
  const { locale } = useFormatLocale();
  const action = useOnlineAction();
  const issue = useIssueRoyaltyStatement();
  const correct = useCorrectRoyaltyStatement();
  const [typed, setTyped] = useState("");

  const { id, currency } = statement;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const parsed = RoyaltyCorrectionInputSchema.safeParse({
    baseMinor: parseMajorToMinor(typed, currency),
  });
  const base = parsed.success ? parsed.data.baseMinor : null;

  return (
    <div className="space-y-2">
      {statement.status === "draft" && (
        <ConfirmButton
          action={action}
          label={t("m73.franchise.issue")}
          title={t("m73.franchise.issueTitle")}
          description={t("m73.franchise.issueBody", { amount: money(statement.royaltyMinor) })}
          onConfirm={() => action.run(() => issue.mutateAsync(id), "m73.franchise.issued")}
        />
      )}
      {canCorrectStatement(statement, agreement, statements) && (
        <ConfirmButton
          action={action}
          label={t("m73.franchise.correct")}
          title={t("m73.franchise.correctTitle")}
          description={t("m73.franchise.correctBody")}
          ready={base !== null && base !== statement.baseMinor}
          onOpen={() => setTyped(formatMinorInput(statement.baseMinor, currency))}
          onConfirm={() =>
            action.run(
              () => correct.mutateAsync({ id, input: { baseMinor: base ?? 0 } }),
              "m73.franchise.corrected",
            )
          }
        >
          <div className="space-y-3">
            <Input
              label={t("m73.franchise.newBase", { currency })}
              inputMode="decimal"
              className="min-h-11"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              {...(base === null ? { error: t("m73.franchise.amountHint") } : {})}
            />
            {base !== null && agreement.rateBps !== null && (
              <p>
                {t("m73.franchise.royalty", { amount: money(royaltyOf(base, agreement.rateBps)) })}
              </p>
            )}
          </div>
        </ConfirmButton>
      )}
      <ActionResult action={action} />
    </div>
  );
}
