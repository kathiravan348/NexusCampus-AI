// Non-Vite consumers (including the fixture generator) use the same English source.
import en from "../messages/en.json";
import hi from "../messages/hi.json";
import ta from "../messages/ta.json";

// Source consumers have these messages available before their first synchronous render.
export const bundledTranslations = { hi, ta };

export default Object.fromEntries(
  Object.entries(en).map(([key, entry]) => [key, entry.message]),
) as Record<keyof typeof en, string>;
