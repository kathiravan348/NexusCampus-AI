import {
  CampusEventInputSchema,
  type CampusEventInput,
  type CampusEventKind,
  type EventAudience,
} from "@nexus/contracts";
import type { MessageKey } from "@nexus/i18n";
import { parseMajorUnits } from "./actionError";

export type EventFieldName =
  "title" | "venue" | "endsAt" | "audiences" | "capacity" | "ticketPrice";
export type EventFieldErrors = Partial<Record<EventFieldName, MessageKey>>;

const FIELD_KEYS: Readonly<Record<EventFieldName, MessageKey>> = {
  title: "m64.event.form.titleRequired",
  venue: "m64.event.form.venueRequired",
  endsAt: "m64.event.form.endsAtInvalid",
  audiences: "m64.event.form.audiencesRequired",
  capacity: "m64.event.form.capacityInvalid",
  ticketPrice: "m64.event.form.ticketPriceInvalid",
};

export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function defaultEventRange(): readonly [string, string] {
  const start = new Date(Date.now() + 86_400_000);
  start.setMinutes(0, 0, 0);
  return [
    toLocalInput(start.toISOString()),
    toLocalInput(new Date(start.getTime() + 7_200_000).toISOString()),
  ];
}

export function mapEventIssues(paths: Iterable<string>): EventFieldErrors {
  const next: EventFieldErrors = {};
  for (const path of paths)
    if (path in FIELD_KEYS) next[path as EventFieldName] = FIELD_KEYS[path as EventFieldName];
  return next;
}

export interface EventFormDraft {
  readonly title: string;
  readonly kind: CampusEventKind;
  readonly campusId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly venue: string;
  readonly audiences: readonly EventAudience[];
  readonly capacityText: string;
  readonly priceText: string;
  readonly currency: string;
}

export type EventFormParseResult =
  | { readonly ok: true; readonly data: CampusEventInput }
  | {
      readonly ok: false;
      readonly fieldErrors: EventFieldErrors;
      readonly submitError: MessageKey | null;
    };

export function parseEventForm(draft: EventFormDraft): EventFormParseResult {
  const errors: EventFieldErrors = {};
  if (!draft.title.trim()) errors.title = "m64.event.form.titleRequired";
  if (!draft.venue.trim()) errors.venue = "m64.event.form.venueRequired";
  if (draft.audiences.length === 0) errors.audiences = "m64.event.form.audiencesRequired";
  const startMs = Date.parse(draft.startsAt);
  const endMs = Date.parse(draft.endsAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs)
    errors.endsAt = "m64.event.form.endsAtInvalid";
  const capTrim = draft.capacityText.trim();
  const capacity = capTrim === "" ? null : /^\d+$/.test(capTrim) ? Number(capTrim) : NaN;
  if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 100_000))
    errors.capacity = "m64.event.form.capacityInvalid";
  const priceTrim = draft.priceText.trim();
  const ticketPrice = priceTrim === "" ? null : parseMajorUnits(priceTrim, draft.currency);
  if (priceTrim !== "" && (ticketPrice === null || ticketPrice < 0))
    errors.ticketPrice = "m64.event.form.ticketPriceInvalid";
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors, submitError: null };

  const parsed = CampusEventInputSchema.safeParse({
    campusId: draft.campusId === "" ? null : draft.campusId,
    title: draft.title.trim(),
    kind: draft.kind,
    startsAt: new Date(startMs).toISOString(),
    endsAt: new Date(endMs).toISOString(),
    venue: draft.venue.trim(),
    audiences: [...draft.audiences],
    capacity,
    ticketPrice,
    currency: ticketPrice === null ? null : draft.currency,
  });
  if (!parsed.success) {
    const mapped = mapEventIssues(parsed.error.issues.map((i) => String(i.path[0] ?? "")));
    return {
      ok: false,
      fieldErrors: mapped,
      submitError: Object.keys(mapped).length > 0 ? null : "m64.action.invalid",
    };
  }
  return { ok: true, data: parsed.data };
}
