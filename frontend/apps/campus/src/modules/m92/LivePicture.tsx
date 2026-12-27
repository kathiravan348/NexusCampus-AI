import type { CameraConnect, CameraViewingEnd } from "@nexus/contracts";
import { useText, type MessageKey } from "@nexus/i18n";
import {
  ApiRequestError,
  useCloseViewing,
  useConnectViewing,
  useStartViewing,
  useViewingSeen,
} from "@nexus/services";
import { Badge, Button } from "@nexus/ui-core";
import { useEffect, useRef, useState } from "react";

type End = CameraViewingEnd | NonNullable<CameraConnect["problem"]> | "refused";
const END_KEY = {
  closed: "m92.watch.end.closed",
  access_ended: "m92.watch.end.accessEnded",
  hours_over: "m92.watch.end.hoursOver",
  lost: "m92.watch.end.lost",
  no_picture: "m92.watch.end.noPicture",
  not_set_up: "m92.watch.end.notSetUp",
  refused: "m92.watch.end.refused",
} as const satisfies Readonly<Record<End, MessageKey>>;

/** The server ends a view after 45 seconds without a sign of life. */
export const SIGN_OF_LIFE_MS = 10_000;
const GATHER_MS = 2000;
const canShow = () => typeof RTCPeerConnection !== "undefined";

/** Waits until the browser knows its own addresses: the video server takes one offer and nothing after it. */
function gathered(peer: RTCPeerConnection): Promise<void> {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, GATHER_MS);
    peer.addEventListener("icegatheringstatechange", () => {
      if (peer.iceGatheringState !== "complete") return;
      clearTimeout(timer);
      resolve();
    });
  });
}

/**
 * The live picture of one camera (NEX-869, D350): received only, without sound, and kept nowhere. The page asks
 * every few seconds whether the view still stands, and takes the picture away as soon as it does not.
 */
export function LivePicture({
  camera,
  onStop,
  onAgain,
  onEnd,
}: {
  readonly camera: { readonly id: string; readonly name: string };
  readonly onStop: () => void;
  readonly onAgain: () => void;
  /** The view ended without the person: what they may watch has perhaps changed. */
  readonly onEnd: () => void;
}) {
  const t = useText();
  const screen = useRef<HTMLVideoElement>(null);
  const [live, setLive] = useState(false);
  const [end, setEnd] = useState<End>();
  const start = useStartViewing().mutateAsync;
  const connect = useConnectViewing().mutateAsync;
  const seen = useViewingSeen().mutateAsync;
  const close = useCloseViewing().mutateAsync;
  const calls = useRef({ start, connect, seen, close, onEnd });
  useEffect(() => {
    calls.current = { start, connect, seen, close, onEnd };
  });

  useEffect(() => {
    if (!canShow()) return;
    const { current: call } = calls;
    let peer: RTCPeerConnection | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let viewing: string | undefined;
    let left = false;
    /** Takes the picture away; the view is closed on the server unless the server ended it. */
    const finish = (reason?: End, endedThere = false) => {
      if (left) return;
      left = true;
      clearInterval(timer);
      peer?.close();
      if (viewing !== undefined && !endedThere) void call.close(viewing).catch(() => undefined);
      if (reason === undefined) return;
      setEnd(reason);
      calls.current.onEnd();
    };
    const run = async () => {
      // Two effects in a row, as React does while developing, open one view only.
      await Promise.resolve();
      if (left) return;
      peer = new RTCPeerConnection();
      peer.addTransceiver("video", { direction: "recvonly" });
      peer.addEventListener("track", (event) => {
        if (screen.current) screen.current.srcObject = new MediaStream([event.track]);
      });
      peer.addEventListener("connectionstatechange", () => {
        if (peer?.connectionState === "failed") finish("lost");
      });
      await peer.setLocalDescription(await peer.createOffer());
      await gathered(peer);
      if (left) return;
      const row = await call.start({ cameraId: camera.id });
      viewing = row.id;
      if (left) {
        void call.close(row.id).catch(() => undefined);
        return;
      }
      const { answer, problem } = await call.connect({
        id: row.id,
        offer: peer.localDescription?.sdp ?? "",
      });
      if (left) return;
      if (answer === null) return finish(problem ?? "no_picture", true);
      await peer.setRemoteDescription({ type: "answer", sdp: answer });
      let missed = 0;
      timer = setInterval(() => {
        call.seen(row.id).then(
          (now) => {
            missed = 0;
            if (now.endReason) finish(now.endReason, true);
          },
          () => {
            missed += 1;
            if (missed >= 3) finish("lost");
          },
        );
      }, SIGN_OF_LIFE_MS);
    };
    run().catch((error: unknown) => {
      const status = error instanceof ApiRequestError ? error.status : 0;
      finish(status === 403 ? "refused" : status === 503 ? "not_set_up" : "lost");
    });
    return () => finish();
  }, [camera.id]);

  if (!canShow()) return <p role="alert">{t("m92.watch.unsupported")}</p>;
  if (end !== undefined)
    return (
      <div className="space-y-3">
        <p role="alert">{t(END_KEY[end])}</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" className="min-h-11" onClick={onAgain}>
            {t("m92.watch.again")}
          </Button>
          <Button type="button" variant="secondary" className="min-h-11" onClick={onStop}>
            {t("common.close")}
          </Button>
        </div>
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-lg border border-border-default bg-bg-raised">
        <video
          ref={screen}
          className="aspect-video w-full object-contain"
          aria-label={t("m92.watch.picture", { camera: camera.name })}
          autoPlay
          muted
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          onPlaying={() => setLive(true)}
          onContextMenu={(event) => event.preventDefault()}
        />
      </div>
      {/* Beside the picture: recorders print the time into its corners. */}
      <p role="status">
        {live ? <Badge tone="success">{t("m92.watch.live")}</Badge> : t("m92.watch.connecting")}
      </p>
      <Button type="button" variant="secondary" className="min-h-11" onClick={onStop}>
        {t("m92.watch.stop")}
      </Button>
    </div>
  );
}
