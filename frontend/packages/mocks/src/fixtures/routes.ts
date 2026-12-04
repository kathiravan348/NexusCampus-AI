import type { HttpHandler } from "msw";
import { m29Handlers } from "../handlers/m29";
import { m30Handlers } from "../handlers/m30";
import { m31Handlers } from "../handlers/m31";
import { m31AssetHandlers } from "../handlers/m31-assets";
import { m32Handlers } from "../handlers/m32";
import { m33Handlers } from "../handlers/m33";
import { m34Handlers } from "../handlers/m34";
import { m35Handlers } from "../handlers/m35";
import { m36Handlers } from "../handlers/m36";
import { m37Handlers } from "../handlers/m37";
import { m38Handlers } from "../handlers/m38";
import { m39Handlers } from "../handlers/m39";
import { m39CirculationHandlers } from "../handlers/m39-circulation";
import { m40Handlers } from "../handlers/m40";
import { m40DoubtHandlers } from "../handlers/m40-doubts";
import { m41Handlers } from "../handlers/m41";
import { m41BookingHandlers } from "../handlers/m41-bookings";
import { m42Handlers } from "../handlers/m42";
import { m42DecisionHandlers } from "../handlers/m42-decisions";
import { m43Handlers } from "../handlers/m43";
import { m43StoreHandlers } from "../handlers/m43-store";
import { m44Handlers } from "../handlers/m44";
import { m44AnswerHandlers } from "../handlers/m44-answers";
import { m45Handlers } from "../handlers/m45";
import { m45WriteHandlers } from "../handlers/m45-writes";
import { m46Handlers } from "../handlers/m46";
import { m91Handlers } from "../handlers/m91";
import { API_BASE } from "../handlers/route";

// m33-attempts.ts and m39-write.ts supply helpers without registering their own routes.
const MODULE_HANDLERS = {
  M29: m29Handlers,
  M30: m30Handlers,
  M31: [...m31Handlers, ...m31AssetHandlers],
  M32: m32Handlers,
  M33: m33Handlers,
  M34: m34Handlers,
  M35: m35Handlers,
  M36: m36Handlers,
  M37: m37Handlers,
  M38: m38Handlers,
  M39: [...m39Handlers, ...m39CirculationHandlers],
  M40: [...m40Handlers, ...m40DoubtHandlers],
  M41: [...m41Handlers, ...m41BookingHandlers],
  M42: [...m42Handlers, ...m42DecisionHandlers],
  M43: [...m43Handlers, ...m43StoreHandlers],
  M44: [...m44AnswerHandlers, ...m44Handlers],
  M45: [...m45WriteHandlers, ...m45Handlers],
  M46: m46Handlers,
  M91: m91Handlers,
} satisfies Record<string, readonly HttpHandler[]>;

type RouteModule = keyof typeof MODULE_HANDLERS;
const MODULES = Object.keys(MODULE_HANDLERS) as RouteModule[];

export function mockRoutes(modules: readonly RouteModule[] = MODULES) {
  const routes = new Map<string, { module: RouteModule; method: string; path: string }>();
  const prefix = `*${API_BASE}/`;
  for (const module of modules) {
    for (const { info } of MODULE_HANDLERS[module]) {
      if (
        typeof info.method !== "string" ||
        typeof info.path !== "string" ||
        !info.path.startsWith(prefix)
      ) {
        throw new Error(`${module}: unexpected mock API route ${info.header}`);
      }
      const method = info.method.toUpperCase();
      const path = info.path.slice(prefix.length - 1).replace(/:(\w+)/g, "{$1}");
      routes.set(`${module} ${method} ${path}`, { module, method, path });
    }
  }
  return [...routes]
    .sort(([first], [second]) => first.localeCompare(second, "en"))
    .map(([, route]) => route);
}

export function mockRoutesJson(): string {
  return `${JSON.stringify(mockRoutes(), null, 2)}\n`;
}
