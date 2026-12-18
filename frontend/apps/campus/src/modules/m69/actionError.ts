import { useText, type MessageKey } from "@nexus/i18n";
import { ApiRequestError, useLearners, useMe, usePeople } from "@nexus/services";
import { useMemo } from "react";
import { countryName } from "./LearnersTab";

export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const PASSPORT_LAST4_RE = /^[A-Za-z0-9]{4}$/;
export const VISA_LAST4_DIGITS_RE = /^\d{4}$/;

const BASE_COUNTRIES = [
  "AU",
  "BR",
  "CA",
  "CH",
  "CN",
  "DE",
  "ES",
  "FR",
  "GB",
  "IE",
  "IN",
  "IT",
  "JP",
  "KR",
  "MX",
  "NL",
  "NZ",
  "PT",
  "SG",
  "US",
  "ZA",
] as const;

/** Whether the signed-in viewer holds `permission` (deny by default). */
export function useM69Permission(permission: string): boolean {
  const me = useMe();
  return me.data?.permissions.includes(permission) ?? false;
}

/**
 * Maps an M69 write error to a fixed message key.
 * Never echoes a learner name or id, passport/visa reference, partner name, course text or reason (V-7).
 */
export function m69ErrorKey(
  error: unknown,
  options?: { readonly conflictKey?: MessageKey },
): MessageKey {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "m69.action.offline";
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return options?.conflictKey ?? "m69.action.conflict";
    if (error.status === 403) return "m69.action.forbidden";
    if (error.status === 404) return "m69.action.notFound";
    if (error.status === 422 || error.status === 400) return "m69.action.invalid";
  }
  return "m69.action.failed";
}

/** Extracts 422 field paths (and root segments) without echoing server message text. */
export function serverFieldPaths(error: unknown): ReadonlySet<string> {
  if (!(error instanceof ApiRequestError) || error.status !== 422) return new Set();
  const paths = new Set<string>();
  for (const detail of error.error.details ?? []) {
    if (!detail.path) continue;
    paths.add(detail.path);
    const root = detail.path.split(".")[0];
    if (root) paths.add(root);
  }
  return paths;
}

/** Country dropdown options formatted as the M69 tabs display them. */
export function countryOptions(
  locale: string,
  extra: readonly (string | null | undefined)[] = [],
): { value: string; label: string }[] {
  const codes = new Set<string>(BASE_COUNTRIES);
  for (const code of extra) if (code) codes.add(code);
  return [...codes]
    .map((value) => ({ value, label: countryName(value, locale) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** Active learners the viewer can read, labelled by preferred or legal name (never raw ids). */
export function useLearnerOptions(): { value: string; label: string }[] {
  const t = useText();
  const learners = useLearners();
  const people = usePeople();
  return useMemo(() => {
    const byPerson = new Map<string, string>();
    for (const p of people.data?.items ?? []) byPerson.set(p.id, p.preferredName ?? p.legalName);
    return (learners.data?.items ?? []).map((learner) => ({
      value: learner.id,
      label: byPerson.get(learner.personId) ?? t("m69.learner.fallback"),
    }));
  }, [learners.data, people.data, t]);
}

export type VisaField = "referenceLast4" | "issuedOn" | "expiresOn" | "conditions";

export function validateVisaFields(input: {
  referenceLast4: string;
  needsDates: boolean;
  issuedOn: string;
  expiresOn: string;
  conditions: string;
}): Partial<Record<VisaField, MessageKey>> {
  const errors: Partial<Record<VisaField, MessageKey>> = {};
  const ref = input.referenceLast4.trim();
  if (ref && !VISA_LAST4_DIGITS_RE.test(ref)) {
    errors.referenceLast4 = "m69.visa.form.referenceLast4Invalid";
  }
  if (input.needsDates) {
    if (!ISO_DATE_RE.test(input.issuedOn.trim())) errors.issuedOn = "m69.visa.form.datesRequired";
    if (!ISO_DATE_RE.test(input.expiresOn.trim())) errors.expiresOn = "m69.visa.form.datesRequired";
    if (
      ISO_DATE_RE.test(input.issuedOn.trim()) &&
      ISO_DATE_RE.test(input.expiresOn.trim()) &&
      input.expiresOn.trim() <= input.issuedOn.trim()
    ) {
      errors.expiresOn = "m69.visa.form.expiresAfterIssued";
    }
  }
  if (input.conditions.trim().length > 300) errors.conditions = "m69.visa.form.conditionsTooLong";
  return errors;
}

export type AgreementField = "partnerName" | "startsOn" | "endsOn" | "seatsPerYear";

export function validateAgreementFields(input: {
  isEdit: boolean;
  partnerName: string;
  startsOn: string;
  compareStart: string;
  endsOn: string;
  seatsPerYear: string;
}): { readonly seats: number; readonly errors: Partial<Record<AgreementField, MessageKey>> } {
  const errors: Partial<Record<AgreementField, MessageKey>> = {};
  const seats = Number(input.seatsPerYear.trim() === "" ? "NaN" : input.seatsPerYear);
  if (!Number.isInteger(seats) || seats < 1 || seats > 500) {
    errors.seatsPerYear = "m69.exchange.form.seatsInvalid";
  }
  if (!input.isEdit && !input.partnerName.trim()) {
    errors.partnerName = "m69.exchange.form.partnerNameRequired";
  }
  if (!input.isEdit && !ISO_DATE_RE.test(input.startsOn)) {
    errors.startsOn = "m69.profile.form.dateRequired";
  }
  if (!ISO_DATE_RE.test(input.endsOn)) errors.endsOn = "m69.profile.form.dateRequired";
  else if (ISO_DATE_RE.test(input.compareStart) && input.endsOn <= input.compareStart) {
    errors.endsOn = "m69.exchange.form.endsAfterStarts";
  }
  return { seats, errors };
}
