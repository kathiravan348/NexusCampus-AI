import { SessionBookingInputSchema, type ClassSession } from "@nexus/contracts";
import {
  formatDateTime,
  isPseudoLocale,
  SOURCE_LOCALE,
  useText,
  type MessageKey,
} from "@nexus/i18n";
import {
  ApiRequestError,
  useBookSession,
  useClassSessions,
  usePackPurchases,
  useSessionBookings,
  useSessionPacks,
} from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { usePlanLearnerName } from "../m38/SupportPlanList";
import { dayIn } from "./SessionSchedule";

const HOLDS_SEAT = new Set(["booked", "attended"]);
const MISSED = new Set(["no_show", "cancelled_by_institution"]);

/**
 * Book a learner into one scheduled class session through the L2 outbox (NEX-309, D108): works offline and sends once
 * when back online. Only learners with a usable pack for this course and kind are offered; a make-up names a missed or
 * institution-cancelled booking of the same course and uses no pack session.
 */
export function BookSessionForm({ session }: { session: ClassSession }) {
  const t = useText();
  const prefix = useId();
  const { locale, timeZone } = useRuntime();
  const safe = isPseudoLocale(locale) ? SOURCE_LOCALE : locale;
  const purchases = usePackPurchases();
  const name = usePlanLearnerName((purchases.data?.items ?? []).map((row) => row.learnerId));
  const packs = useSessionPacks();
  const bookings = useSessionBookings();
  const sessions = useClassSessions();
  const book = useBookSession();
  const [learnerId, setLearnerId] = useState("");
  const [makeUpFor, setMakeUpFor] = useState("");
  const [error, setError] = useState<MessageKey | null>(null);
  const [outcome, setOutcome] = useState<"queued" | "sent" | null>(null);

  const today = dayIn(timeZone, new Date());
  const allBookings = bookings.data?.items ?? [];
  const courseOf = (sessionId: string) =>
    sessions.data?.items.find((row) => row.id === sessionId)?.courseId;
  const usable = (purchases.data?.items ?? [])
    .filter((row) => {
      const pack = packs.data?.items.find((p) => p.id === row.packId);
      return (
        row.status === "active" &&
        row.expiresOn >= today &&
        pack?.courseId === session.courseId &&
        pack.trial === (session.kind === "trial")
      );
    })
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  const booked = new Set(
    allBookings
      .filter((row) => row.sessionId === session.id && row.status === "booked")
      .map((row) => row.learnerId),
  );
  const learnerIds = [...new Set(usable.map((row) => row.learnerId))].filter(
    (id) => !booked.has(id),
  );
  const madeUp = new Set(
    allBookings.filter((row) => HOLDS_SEAT.has(row.status)).map((row) => row.makeUpForBookingId),
  );
  const missed = allBookings.filter(
    (row) =>
      row.learnerId === learnerId &&
      MISSED.has(row.status) &&
      courseOf(row.sessionId) === session.courseId &&
      !madeUp.has(row.id),
  );
  const startOf = (sessionId: string) => {
    const startsAt = sessions.data?.items.find((row) => row.id === sessionId)?.startsAt;
    return startsAt ? formatDateTime(startsAt, { locale: safe, timeZone }) : "";
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (book.isPending) return;
    const purchase = usable.find((row) => row.learnerId === learnerId);
    const parsed = SessionBookingInputSchema.safeParse({
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
      sessionId: session.id,
      learnerId,
      purchaseId: purchase?.id,
      makeUpForBookingId: makeUpFor || null,
    });
    if (!parsed.success) return setError("m41.book.choose");
    setError(null);
    setOutcome(null);
    try {
      const result = await book.mutateAsync(parsed.data);
      setOutcome(result.queued ? "queued" : "sent");
      setLearnerId("");
      setMakeUpFor("");
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : 0;
      setError(
        status === 409
          ? "m41.book.conflict"
          : status === 422
            ? "m41.book.invalid"
            : "m41.action.failed",
      );
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => void submit(e)}
      aria-labelledby={prefix + "title"}
      className="space-y-3 rounded-lg border border-border-default bg-bg-surface p-4"
    >
      <h3 id={prefix + "title"} className="font-semibold text-text-primary">
        {t("m41.book.title")}
      </h3>
      <Select
        label={t("m41.book.learner")}
        value={learnerId}
        onChange={(e) => {
          setLearnerId(e.target.value);
          setMakeUpFor("");
        }}
        placeholder={t(learnerIds.length === 0 ? "m41.book.nobody" : "m41.book.learnerPlaceholder")}
        options={learnerIds.map((id, index) => ({ value: id, label: name(id, index) }))}
      />
      {missed.length > 0 && (
        <Select
          label={t("m41.book.makeUp")}
          value={makeUpFor}
          onChange={(e) => setMakeUpFor(e.target.value)}
          placeholder={t("m41.book.notMakeUp")}
          options={missed.map((row) => ({
            value: row.id,
            label: t("m41.book.missedOption", { start: startOf(row.sessionId) }),
          }))}
        />
      )}
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {outcome && (
        <p role="status" className="text-body-sm text-text-primary">
          {t(outcome === "queued" ? "m41.book.queued" : "m41.book.sent")}
        </p>
      )}
      <Button type="submit" className="min-h-11" disabled={book.isPending}>
        {book.isPending ? t("m41.action.saving") : t("m41.book.submit")}
      </Button>
    </form>
  );
}
