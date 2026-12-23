import { listOutbox } from "@nexus/offline";
import { act, renderHook, waitFor } from "@testing-library/react";
import { z } from "zod";
import { ApiClient, ApiRequestError } from "./client";
import { useEdgeCopyTime } from "./edge";
import { outboxTransport, useOutboxMutation } from "./mutation";
import { useServices } from "./query";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "./test-utils";

startMockServer();

const AT = "2026-12-23T06:00:00.000Z";
const Row = z.strictObject({ id: z.string() });

function answers(status: number, body: unknown, mark?: string, at?: string) {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: {
          ...(mark ? { "X-Nexus-Edge": mark } : {}),
          ...(at ? { "X-Nexus-Edge-At": at } : {}),
        },
      }),
    );
}
const real = (fetch: () => Promise<Response>) =>
  new ApiClient({ mode: "real", identity: () => null, fetch });

describe("a campus server without internet", () => {
  it("tells how old the data on the screen is, until the main server answers again", async () => {
    const { result } = renderHook(() => useEdgeCopyTime());
    expect(result.current).toBeNull();
    await act(() => real(answers(200, { id: "a" }, "copy", AT)).get("/me", Row));
    expect(result.current).toBe(AT);
    await act(() => real(answers(200, { id: "a" })).get("/me", Row));
    expect(result.current).toBeNull();
  });

  it("counts as offline for what it cannot answer", async () => {
    const error = { error: { code: "internal", message: "This needs the internet." } };
    const call = real(answers(503, error, "offline")).get("/learners", Row);
    await expect(call).rejects.toMatchObject({ status: 503, offline: true });
    const plain = real(answers(503, error)).get("/learners", Row);
    await expect(plain).rejects.toMatchObject({ status: 503, offline: false });
  });

  it("keeps a change, so this device does not send it twice", async () => {
    signInAs(ADMIN);
    const db = freshDb();
    let sent = 0;
    const { result } = renderHook(
      () => ({
        services: useServices(),
        write: useOutboxMutation<{ note: string }, { id: string }>({
          moduleId: "M60",
          operation: "gate.record",
          mergeRule: "append-only",
          send: () => {
            sent += 1;
            return real(answers(202, { held: true }, "held")).send("POST", "/gate-log", {}, Row);
          },
        }),
      }),
      { wrapper: wrapper({ db }) },
    );
    await waitFor(() => expect(result.current.services.scope).not.toBeNull());
    const outcome = await act(() => result.current.write.mutateAsync({ note: "x" }));
    expect(outcome.queued).toBe(true);
    const scope = { tenantId: ADMIN.tenantId, userId: ADMIN.userId };
    expect(await listOutbox(db, scope)).toEqual([]);

    const entry = { moduleId: "M60", operation: "gate.record", payload: {}, idempotencyKey: "k" };
    const again = await outboxTransport(entry as Parameters<typeof outboxTransport>[0]);
    expect(again).toEqual({ kind: "ok" });
    expect(sent).toBe(2);
    expect(new ApiRequestError(202, { code: "internal", message: "x" }).offline).toBe(false);
  });
});
