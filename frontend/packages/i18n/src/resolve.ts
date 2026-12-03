// The resolve subpath also serves synchronous fixture generation and parity tests.
import hi from "../messages/hi.json";
import ta from "../messages/ta.json";

export { default as MESSAGE_DESCRIPTIONS } from "../vite/english-descriptions";
type Catalog = Readonly<Partial<Record<string, string>>>;
export const LOCALE_CATALOGS: Readonly<Record<string, Catalog>> = {
  hi,
  ta,
};

export * from "./catalogs";
