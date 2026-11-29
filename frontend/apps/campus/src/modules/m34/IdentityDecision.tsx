import type { IdentityDecisionInput, ProctoringSession } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { ApiRequestError, useDecideIdentity, useProctoringSettings } from "@nexus/services";
import { Button, Card } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";

export const identityKey = {
  pending: "m34.identity.pending",
  verified: "m34.identity.verified",
  not_verified: "m34.identity.notVerified",
  not_required: "m34.identity.notRequired",
} as const;

type Props = {
  session: ProctoringSession;
  canManage: boolean;
  online: boolean;
  staffName: (id: string) => string;
  refresh: () => void;
};

export function IdentityDecision({ session, canManage, online, staffName, refresh }: Props) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const needsDecision = canManage && session.identityResult === "pending";
  const settings = useProctoringSettings(needsDecision ? session.testId : null);
  const mutation = useDecideIdentity();
  const [choice, setChoice] = useState<IdentityDecisionInput["result"] | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const result =
    needsDecision && settings.data?.identityCheck === "none"
      ? "not_required"
      : session.identityResult;
  const disabled = !online || mutation.isPending;
  const prompt = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (choice) prompt.current?.focus();
  }, [choice]);

  function confirm() {
    if (!choice || disabled || !needsDecision || !settings.data || result !== "pending") return;
    setError(null);
    mutation.mutate(
      { sessionId: session.id, testId: session.testId, input: { result: choice } },
      {
        onSuccess: () => setChoice(null),
        onError: (cause) => {
          setChoice(null);
          if (cause instanceof ApiRequestError && cause.status === 409) {
            setError("m34.identity.alreadyDecided");
            refresh();
            void settings.refetch();
          } else {
            setError(navigator.onLine ? "m34.identity.saveError" : "m34.offline.connectToReview");
          }
        },
      },
    );
  }

  return (
    <Card headingAs="h3" title={t("m34.identity.heading")}>
      <div className="space-y-3">
        <p>{t("m34.identity.humanOnlyNote")}</p>
        <p role="status">{t(identityKey[result])}</p>
        {session.identityCheckedByStaffProfileId && session.identityCheckedAt && (
          <p className="break-words">
            {t("m34.identity.decidedBy", {
              person: staffName(session.identityCheckedByStaffProfileId),
              time: formatDateTime(session.identityCheckedAt, {
                locale: isPseudoLocale(locale) ? SOURCE_LOCALE : locale,
                timeZone,
              }),
            })}
          </p>
        )}
        {error && <p role="alert">{t(error)}</p>}
        {needsDecision &&
          result === "pending" &&
          (settings.data ? (
            choice ? (
              <div className="space-y-2">
                <p ref={prompt} tabIndex={-1}>
                  {t(
                    choice === "verified"
                      ? "m34.identity.confirmVerified"
                      : "m34.identity.confirmNotVerified",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button disabled={mutation.isPending} onClick={() => setChoice(null)}>
                    {t("common.cancel")}
                  </Button>
                  <Button disabled={disabled} onClick={confirm}>
                    {t("m34.identity.confirm")}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(["verified", "not_verified"] as const).map((value) => (
                  <Button
                    key={value}
                    disabled={disabled}
                    onClick={() => {
                      setError(null);
                      setChoice(value);
                    }}
                  >
                    {t(identityKey[value])}
                  </Button>
                ))}
              </div>
            )
          ) : settings.isError ? (
            <div>
              <p>{t("common.error")}</p>
              <Button onClick={() => void settings.refetch()}>{t("common.retry")}</Button>
            </div>
          ) : (
            <p role="status">{t("common.loading")}</p>
          ))}
      </div>
    </Card>
  );
}
