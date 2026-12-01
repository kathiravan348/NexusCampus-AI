import { formatDate, isPseudoLocale, SOURCE_LOCALE, useText } from "@nexus/i18n";
import { useCredentialVerification } from "@nexus/services";
import { Badge, Button, Input } from "@nexus/ui-core";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { LoadState } from "../m35/MasteryList";
import { camel } from "../m38/SupportPlanList";

const RESULT_TONE = {
  valid: "success",
  revoked: "danger",
  expired: "warning",
  not_found: "neutral",
} as const;

function subscribeOnline(refresh: () => void) {
  window.addEventListener("online", refresh);
  window.addEventListener("offline", refresh);
  return () => {
    window.removeEventListener("online", refresh);
    window.removeEventListener("offline", refresh);
  };
}

/** The public answer for one code: never a learner name (V-7). */
function Answer({ code }: { code: string }) {
  const t = useText();
  const { locale } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const answer = useCredentialVerification(code);
  if (answer.isError) return <LoadState retry={answer.refetch} />;
  if (!answer.data) return <LoadState />;
  const row = answer.data;
  return (
    <div role="status" className="space-y-1 rounded-md border border-border-default p-3">
      <Badge tone={RESULT_TONE[row.result]}>{t(`m45.verify.result.${camel(row.result)}`)}</Badge>
      {row.credentialName && (
        <p className="break-words font-semibold">
          {row.kind
            ? `${row.credentialName} · ${t(`m45.kind.${camel(row.kind)}`)}`
            : row.credentialName}
        </p>
      )}
      {row.institutionName && <p className="break-words">{row.institutionName}</p>}
      {row.issuedOn && (
        <p className="text-body-sm">
          {t("m45.verify.issued", { date: formatDate(row.issuedOn, { locale: safe }) })}
        </p>
      )}
      {row.expiresOn && (
        <p className="text-body-sm">
          {t("m45.verify.expires", { date: formatDate(row.expiresOn, { locale: safe }) })}
        </p>
      )}
    </div>
  );
}

/** Check a verification code against the public endpoint (needs a connection). */
export function VerifyCode() {
  const t = useText();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine);
  const [draft, setDraft] = useState("");
  const [code, setCode] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setCode(draft.trim().toUpperCase());
  };

  return (
    <div className="space-y-4">
      <p className="text-body-sm text-text-secondary">{t("m45.verify.intro")}</p>
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <Input
            label={t("m45.verify.label")}
            value={draft}
            autoComplete="off"
            spellCheck={false}
            maxLength={64}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
        <Button type="submit" className="min-h-11" disabled={!online || draft.trim() === ""}>
          {t("m45.verify.check")}
        </Button>
      </form>
      {!online && <p role="status">{t("m45.verify.offline")}</p>}
      {online && code !== "" && <Answer code={code} />}
    </div>
  );
}
