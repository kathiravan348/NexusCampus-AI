import "fake-indexeddb/auto";
import { configure } from "@testing-library/react";
import { transferableAbortController } from "node:util";

// jsdom replaces AbortController/AbortSignal, but Node's fetch (used by MSW in tests) only accepts
// its own signals. Put Node's classes back; browsers have one implementation, so the app is unaffected.
const nodeController = transferableAbortController();
globalThis.AbortController = nodeController.constructor as typeof AbortController;
globalThis.AbortSignal = nodeController.signal.constructor as typeof AbortSignal;

// Hooks firing several queries can take over 1 s under the full workspace run (M40, M60 flaked); as campus / control.
configure({ asyncUtilTimeout: 10_000 });
