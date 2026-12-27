/** A moving demo picture for the live view (NEX-869): a second peer in the same page, no camera and no server. */

const running = new Map<string, () => void>();

export function stopPicture(viewingId: string): void {
  running.get(viewingId)?.();
  running.delete(viewingId);
}

/** The answer to the offer of the page; null where the browser cannot do it, such as in tests. */
export async function demoPicture(viewingId: string, offer: string): Promise<string | null> {
  if (typeof RTCPeerConnection === "undefined" || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const pen = canvas.getContext("2d");
  if (!pen) return null;
  const draw = () => {
    const at = (Date.now() / 20) % canvas.width;
    pen.fillStyle = "slategray";
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = "gainsboro";
    pen.fillRect(0, 240, canvas.width, 120);
    pen.fillStyle = "steelblue";
    pen.fillRect(at - 20, 170, 40, 90);
    pen.beginPath();
    pen.arc(at, 150, 20, 0, Math.PI * 2);
    pen.fill();
  };
  draw();
  const timer = setInterval(draw, 100);
  const peer = new RTCPeerConnection();
  const stream = canvas.captureStream(10);
  running.set(viewingId, () => {
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    peer.close();
  });
  try {
    await peer.setRemoteDescription({ type: "offer", sdp: offer });
    stream.getTracks().forEach((track) => peer.addTrack(track, stream));
    await peer.setLocalDescription();
    if (peer.iceGatheringState !== "complete")
      await new Promise<void>((resolve) => {
        peer.addEventListener("icegatheringstatechange", () => {
          if (peer.iceGatheringState === "complete") resolve();
        });
        setTimeout(resolve, 2000);
      });
    return peer.localDescription?.sdp ?? null;
  } catch {
    stopPicture(viewingId);
    return null;
  }
}
