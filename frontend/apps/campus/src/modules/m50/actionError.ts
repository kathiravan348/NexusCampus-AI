import type { MessageKey } from "@nexus/i18n";
import { ApiRequestError, useMe } from "@nexus/services";
import { useState } from "react";
import { useOnline } from "../../app/RouteGuard";
import { readFailed } from "../m35/MasteryList";

export function m50ErrorKey(error: unknown): MessageKey {
  if (
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    error instanceof TypeError ||
    (error instanceof ApiRequestError && error.offline)
  ) {
    return "m50.action.offline";
  }
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "m50.action.conflict";
    if (error.status === 403) return "m50.action.forbidden";
    if (error.status === 404) return "m50.action.notFound";
    if (error.status === 400 || error.status === 422) return "m50.action.invalid";
  }
  return "m50.action.failed";
}

export function useM50Permission(permission: string): boolean {
  const me = useMe();
  return !readFailed(me) && (me.data?.permissions.includes(permission) ?? false);
}

export function useM50ViewerProfile(): string | null {
  const me = useMe();
  if (!me.data || readFailed(me)) return null;
  const { person, roleProfiles } = me.data;
  const staff = roleProfiles.find(
    (profile) => profile.kind === "staff" && profile.personId === person.id,
  );
  return staff?.id ?? null;
}

export type AppraisalNotice = (message: MessageKey | null) => void;

export function useM50Action(onNotice: AppraisalNotice) {
  const online = useOnline();
  const [error, setError] = useState<MessageKey | null>(null);

  async function run(write: () => Promise<unknown>, success: MessageKey): Promise<boolean> {
    onNotice(null);
    setError(null);
    if (!online) {
      setError("m50.action.offline");
      return false;
    }
    try {
      await write();
      onNotice(success);
      return true;
    } catch (err) {
      setError(m50ErrorKey(err));
      return false;
    }
  }

  return { online, error, setError, run };
}

export function textFieldError(value: string, maxLength: number): MessageKey | undefined {
  if (!value) return "m50.action.required";
  if (value.length > maxLength) return "m50.action.tooLong";
  return undefined;
}
