import { LoanIssueInputSchema } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useIssueLoan, useLearners, useLibraryCopies } from "@nexus/services";
import { Button, Select } from "@nexus/ui-core";
import { useId, useState, type FormEvent } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useBorrowerName, useTitles } from "./BorrowerActivity";

const inputClass =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border-default bg-bg-surface px-3 py-2 text-text-primary";
const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 14;
const MAX_DAYS = 120;

/** The institution's calendar day (`YYYY-MM-DD`) plus `days`, as the server checks `dueOn` (D103). */
export function institutionDay(timeZone: string, days = 0, now = new Date()): string {
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(Date.parse(`${today}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

type Outcome = "queued" | "sent";

/** Issue a copy at the desk through the L2 outbox (NEX-291): works offline and sends once when back online. */
export function IssueLoanForm() {
  const t = useText();
  const prefix = useId();
  const { timeZone } = useRuntime();
  const copies = useLibraryCopies();
  const learners = useLearners();
  const { name } = useBorrowerName();
  const { ofCopy } = useTitles();
  const issue = useIssueLoan();
  const [copyId, setCopyId] = useState("");
  const [borrower, setBorrower] = useState("");
  const [dueOn, setDueOn] = useState(() => institutionDay(timeZone, DEFAULT_DAYS));
  const [error, setError] = useState<MessageKey | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const available = (copies.data?.items ?? []).filter((copy) => copy.status === "available");
  const borrowers = (learners.data?.items ?? []).filter((row) => row.status === "enrolled");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (issue.isPending) return;
    if (!copyId || !borrower) return setError("m39.issue.choose");
    const parsed = LoanIssueInputSchema.safeParse({
      clientId: globalThis.crypto.randomUUID(),
      deviceId: null,
      copyId,
      borrowerProfileId: borrower,
      dueOn,
    });
    const tooLate = dueOn > institutionDay(timeZone, MAX_DAYS);
    if (!parsed.success || tooLate || dueOn < institutionDay(timeZone)) {
      return setError("m39.issue.dueError");
    }
    setError(null);
    setOutcome(null);
    try {
      const result = await issue.mutateAsync(parsed.data);
      setOutcome(result.queued ? "queued" : "sent");
      setCopyId("");
      setBorrower("");
    } catch (err) {
      const status = err instanceof ApiRequestError ? err.status : 0;
      setError(
        status === 409
          ? "m39.issue.conflict"
          : status === 422
            ? "m39.issue.invalid"
            : "m39.action.failed",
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
      <h2 id={prefix + "title"} className="text-section-title font-semibold text-text-primary">
        {t("m39.issue.title")}
      </h2>
      <Select
        label={t("m39.issue.copy")}
        value={copyId}
        onChange={(e) => setCopyId(e.target.value)}
        placeholder={t("m39.issue.copyPlaceholder")}
        options={available.map((copy) => ({
          value: copy.id,
          label: t("m39.issue.copyOption", { title: ofCopy(copy.id), barcode: copy.barcode }),
        }))}
      />
      <Select
        label={t("m39.issue.borrower")}
        value={borrower}
        onChange={(e) => setBorrower(e.target.value)}
        placeholder={t("m39.issue.borrowerPlaceholder")}
        options={borrowers.map((row, index) => ({
          value: row.roleProfileId,
          label: name(row.roleProfileId, index),
        }))}
      />
      <label className="block">
        <span className="font-semibold text-text-primary">{t("m39.issue.due")}</span>
        <input
          type="date"
          className={inputClass}
          value={dueOn}
          min={institutionDay(timeZone)}
          max={institutionDay(timeZone, MAX_DAYS)}
          onChange={(e) => setDueOn(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t(error)}
        </p>
      )}
      {outcome && (
        <p role="status" className="text-body-sm text-text-primary">
          {t(outcome === "queued" ? "m39.issue.queued" : "m39.issue.sent")}
        </p>
      )}
      <Button type="submit" className="min-h-11" disabled={issue.isPending}>
        {issue.isPending ? t("m39.action.saving") : t("m39.issue.submit")}
      </Button>
    </form>
  );
}
