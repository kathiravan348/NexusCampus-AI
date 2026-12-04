import type { HttpHandler } from "msw";
import { m29Handlers } from "../handlers/m29";
import { m30Handlers } from "../handlers/m30";
import { m31Handlers } from "../handlers/m31";
import { m32Handlers } from "../handlers/m32";
import { m33Handlers } from "../handlers/m33";
import { m34Handlers } from "../handlers/m34";
import { m35Handlers } from "../handlers/m35";
import { m36Handlers } from "../handlers/m36";
import { API_BASE } from "../handlers/route";

// m33-attempts.ts supplies resolvers for the handlers registered in m33.ts.
const MODULE_HANDLERS = {
  M29: m29Handlers,
  M30: m30Handlers,
  M31: m31Handlers,
  M32: m32Handlers,
  M33: m33Handlers,
  M34: m34Handlers,
  M35: m35Handlers,
  M36: m36Handlers,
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
