import type { FlagReviewInput, ProctoringFlag } from "@nexus/contracts";
import {
  formatDateTime,
  formatNumber,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import { ApiRequestError, useProctoringFlags, useReviewFlag } from "@nexus/services";
import { Badge, Button, Card, EmptyState } from "@nexus/ui-core";
import { useId, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";

const kindKey = {
  tab_switch: "m34.flagKind.tabSwitch",
  window_blur: "m34.flagKind.windowBlur",
  copy_paste: "m34.flagKind.copyPaste",
  device_disconnected: "m34.flagKind.deviceDisconnected",
  no_person_visible: "m34.flagKind.noPersonVisible",
  another_person_visible: "m34.flagKind.anotherPersonVisible",
  other_voices: "m34.flagKind.otherVoices",
  other: "m34.flagKind.other",
} as const;
const sourceKey = {
  browser: "m34.flagSource.browser",
  ai: "m34.flagSource.ai",
  staff: "m34.flagSource.staff",
} as const;
const reviewKey = {
  pending: "m34.flagReview.pending",
  dismissed: "m34.flagReview.dismissed",
  upheld: "m34.flagReview.upheld",
} as const;

type Props = {
  sessionId: string;
  online: boolean;
  staffName: (id: string) => string;
};

function FlagRow({
  flag,
  online,
  staffName,
  refresh,
}: Pick<Props, "online" | "staffName"> & { flag: ProctoringFlag; refresh: () => void }) {
  const t = useText();
  const { locale, timeZone } = useRuntime();
  const safeLocale = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const time = (iso: string) => formatDateTime(iso, { locale: safeLocale, timeZone });
  const digits = (n: number) =>
    formatNumber(n, safeLocale, { minimumIntegerDigits: 2, useGrouping: false });
  const offset =
    digits(Math.floor(flag.offsetSeconds / 60)) + ":" + digits(flag.offsetSeconds % 60);
  const id = useId();
  const noteField = useRef<HTMLTextAreaElement>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const mutation = useReviewFlag();
  const disabled = !online || mutation.isPending;
  const invalid = error === "m34.flags.noteRequired" || error === "m34.flags.noteTooLong";

  function decide(review: FlagReviewInput["review"]) {
    if (disabled || flag.review !== "pending") return;
    const trimmed = note.trim();
    if (note.length > 1000) {
      setError("m34.flags.noteTooLong");
      noteField.current?.focus();
      return;
    }
    if (review === "upheld" && !trimmed) {
      setError("m34.flags.noteRequired");
      noteField.current?.focus();
      return;
    }
    setError(null);
    mutation.mutate(
      { flagId: flag.id, sessionId: flag.sessionId, input: { review, note: trimmed || null } },
      {
        onSuccess: () => setNote(""),
        onError: (cause) => {
          if (cause instanceof ApiRequestError && cause.status === 409) {
            setError("m34.flags.alreadyReviewed");
            refresh();
          } else {
            setError(navigator.onLine ? "m34.flags.saveError" : "m34.offline.connectToReview");
          }
        },
      },
    );
  }

  return (
    <li className="min-w-0 space-y-2 rounded-md border border-border-default p-3">
      <h4 className="font-semibold">{t(kindKey[flag.kind])}</h4>
      <p>{t("m34.flags.source", { source: t(sourceKey[flag.source]) })}</p>
      {flag.aiGenerated && flag.confidenceBps !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info">{t("m34.flags.aiSuggestion")}</Badge>
          <span>
            {t("m34.flags.confidence", {
              percent: formatNumber(flag.confidenceBps / 100, safeLocale),
            })}
          </span>
        </div>
      )}
      <p className="break-words">{flag.reason}</p>
      <div className="flex flex-wrap gap-x-4 text-body-sm text-text-secondary">
        <time dateTime={flag.occurredAt}>
          {t("m34.flags.occurredAt", { time: time(flag.occurredAt) })}
        </time>
        <span>{t("m34.flags.offset", { offset })}</span>
      </div>
      <p role="status">{t(reviewKey[flag.review])}</p>
      {flag.review === "pending" ? (
        <div className="space-y-2">
          <label htmlFor={id}>{t("m34.flags.noteLabel")}</label>
          <textarea
            ref={noteField}
            id={id}
            className="block w-full rounded-md border border-border-default bg-bg-surface p-2 text-text-primary focus-visible:ring-2 focus-visible:ring-brand-primary"
            rows={3}
            disabled={disabled}
            aria-invalid={invalid}
            aria-describedby={id + "-count" + (invalid ? " " + id + "-error" : "")}
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              setError(null);
            }}
          />
          <p id={id + "-count"} className="text-body-sm text-text-secondary">
            {t("m34.flags.noteCounter", {
              count: formatNumber(note.length, safeLocale),
              max: formatNumber(1000, safeLocale),
            })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={disabled} onClick={() => decide("dismissed")}>
              {t("m34.flags.dismiss")}
            </Button>
            <Button disabled={disabled} onClick={() => decide("upheld")}>
              {t("m34.flags.uphold")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-1 break-words">
          {flag.reviewedByStaffProfileId && flag.reviewedAt && (
            <p>
              {t("m34.flags.reviewedBy", {
                person: staffName(flag.reviewedByStaffProfileId),
                time: time(flag.reviewedAt),
              })}
            </p>
          )}
          <p className="whitespace-pre-wrap">{flag.reviewNote ?? t("m34.flags.noNote")}</p>
        </div>
      )}
      {error && (
        <p id={id + "-error"} role="alert">
          {t(error)}
        </p>
      )}
    </li>
  );
}

export function FlagReview({ sessionId, online, staffName }: Props) {
  const t = useText();
  const flags = useProctoringFlags(sessionId);
  return (
    <Card headingAs="h3" title={t("m34.flags.heading")}>
      {flags.isPending ? (
        <p role="status">{t("common.loading")}</p>
      ) : flags.isError && !flags.data ? (
        <EmptyState
          tone="error"
          title={t("m34.flags.error")}
          action={<Button onClick={() => void flags.refetch()}>{t("common.retry")}</Button>}
        />
      ) : flags.data?.items.length ? (
        <ul className="space-y-3">
          {flags.data.items.map((flag) => (
            <FlagRow
              key={flag.id}
              flag={flag}
              online={online}
              staffName={staffName}
              refresh={() => void flags.refetch()}
            />
          ))}
        </ul>
      ) : (
        <EmptyState title={t("m34.flags.empty")} description={t("m34.flags.emptyBody")} />
      )}
    </Card>
  );
}
