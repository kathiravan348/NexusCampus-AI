/** One question of an extension to our page. Everything in it was written by the extension, so nothing is trusted. */
export type Ask =
  | { readonly type: "context"; readonly id: number }
  | { readonly type: "refused"; readonly id: number }
  | {
      readonly type: "get";
      readonly id: number;
      readonly path: string;
      readonly query: Readonly<Record<string, string | number | boolean>>;
    };

/** A plain path below `/api/v1`: no dots, no host, no query of its own. */
const PATH = /^(\/[A-Za-z0-9][A-Za-z0-9_-]*)+$/;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `null` when it is no question at all; `refused` when it asks for something an extension cannot have. */
export function readAsk(value: unknown): Ask | null {
  if (!isRecord(value) || value["nexus"] !== 1) return null;
  const { id, type, path, query = {} } = value;
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return null;
  if (type === "context") return { type, id };
  if (type !== "get" || typeof path !== "string" || path.length > 300 || !PATH.test(path))
    return { type: "refused", id };
  const entries = isRecord(query) ? Object.entries(query) : null;
  if (!entries || entries.length > 30) return { type: "refused", id };
  const plain: Record<string, string | number | boolean> = {};
  for (const [key, entry] of entries) {
    if (typeof entry !== "string" && typeof entry !== "number" && typeof entry !== "boolean")
      return { type: "refused", id };
    plain[key] = entry;
  }
  return { type, id, path, query: plain };
}
