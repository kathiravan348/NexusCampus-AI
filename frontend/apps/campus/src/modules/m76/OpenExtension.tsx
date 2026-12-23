import type { ExtensionFrame } from "@nexus/contracts";
import { getDirection, useText } from "@nexus/i18n";
import { ApiRequestError, useOpenExtension, useReadForExtension } from "@nexus/services";
import { Button, Modal } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";
import { useRuntime } from "../../app/TenantRuntime";
import { useOnline } from "../../app/RouteGuard";
import { readAsk } from "./ask";

/** Opens an installed extension in a closed frame (NEX-695, D295). */
export function OpenExtension({
  installId,
  name,
}: {
  readonly installId: string;
  readonly name: string;
}) {
  const t = useText();
  const online = useOnline();
  const open = useOpenExtension();
  const [frame, setFrame] = useState<ExtensionFrame>();
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="min-h-11"
        aria-label={t("m76.open.label", { name })}
        disabled={!online || open.isPending}
        onClick={() => open.mutate(installId, { onSuccess: setFrame })}
      >
        {t("m76.open.action")}
      </Button>
      {open.isError && (
        <p role="alert" className="text-body-sm text-danger-text">
          {t("m76.open.failed")}
        </p>
      )}
      <Modal
        open={frame !== undefined}
        onOpenChange={(next) => {
          if (!next) setFrame(undefined);
        }}
        size="xl"
        title={name}
        description={t("m76.open.note")}
      >
        {frame && <ClosedFrame installId={installId} name={name} url={frame.url} />}
      </Modal>
    </div>
  );
}

/** The only way out for an extension: it asks this page, and this page reads for it with the narrowed rights. */
function ClosedFrame({
  installId,
  name,
  url,
}: {
  readonly installId: string;
  readonly name: string;
  readonly url: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const read = useReadForExtension(installId);
  const { locale } = useRuntime();
  useEffect(() => {
    const stop = new AbortController();
    const answer = (id: number, values: object) => {
      if (!stop.signal.aborted)
        frame.current?.contentWindow?.postMessage(
          { nexus: 1, id, ...values },
          window.location.origin,
        );
    };
    const onMessage = (event: MessageEvent<unknown>) => {
      const from = frame.current?.contentWindow;
      if (!from || event.source !== from || event.origin !== window.location.origin) return;
      const ask = readAsk(event.data);
      if (!ask) return;
      if (ask.type === "context") {
        answer(ask.id, { data: { locale, direction: getDirection(locale) } });
        return;
      }
      if (ask.type === "refused") {
        answer(ask.id, { error: { code: "invalid_request", status: 400 } });
        return;
      }
      read(ask.path, ask.query, stop.signal).then(
        (data) => answer(ask.id, { data }),
        (error: unknown) =>
          answer(ask.id, {
            error:
              error instanceof ApiRequestError
                ? { code: error.error.code, status: error.status }
                : { code: "internal", status: 0 },
          }),
      );
    };
    window.addEventListener("message", onMessage);
    return () => {
      stop.abort();
      window.removeEventListener("message", onMessage);
    };
  }, [locale, read]);
  return (
    <iframe
      ref={frame}
      src={url}
      title={name}
      className="h-[60vh] w-full rounded-lg border border-border-default"
    />
  );
}
