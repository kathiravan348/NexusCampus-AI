import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError } from "@nexus/services";
import { useRef, useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { practicalTimeAsUtc } from "../m89/PracticalTab";

/** Wall-clock `YYYY-MM-DDTHH:mm` in the institution's time zone, for `datetime-local` inputs. */
export function facilityLocalTime(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

/** Institution wall-clock time → UTC ISO-8601 without milliseconds, or null when invalid. */
export function facilityUtc(value: string, timeZone: string) {
  if (!value) return null;
  const utc = practicalTimeAsUtc(value, timeZone);
  return utc === null ? null : new Date(utc).toISOString().replace(".000Z", "Z");
}

function errorKey(cause: unknown, conflict: MessageKey): MessageKey {
  if (!navigator.onLine) return "m59.action.offline";
  if (cause instanceof ApiRequestError) {
    if (cause.status === 409) return conflict;
    if (cause.status === 422) return "m59.action.invalid";
    if (cause.status === 403) return "m59.action.forbidden";
    if (cause.status === 404) return "m59.action.notFound";
  }
  return "common.error";
}

/** Online-only write state: one request at a time, fixed error texts, never the entered text. */
export function useFacilityWrite(conflict: MessageKey = "m59.action.conflict") {
  const online = useOnline();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  async function save(action: () => Promise<void>, allowOffline = false) {
    if (inFlight.current) return;
    if (!allowOffline && (!online || !navigator.onLine)) {
      setError("m59.action.offline");
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(errorKey(cause, conflict));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { online, busy, error, setError, save };
}
