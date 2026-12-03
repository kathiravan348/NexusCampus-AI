import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

// Build the two English maps separately. Non-Vite consumers use the equivalent TS modules.
export function englishCatalogPlugin() {
  const source = fileURLToPath(new URL("../messages/en.json", import.meta.url));
  const srcDirectory = fileURLToPath(new URL("../src/", import.meta.url)).replaceAll("\\", "/");
  const fields = new Map<string, "message" | "description">([
    [
      fileURLToPath(new URL("./english-messages.ts", import.meta.url)).replaceAll("\\", "/"),
      "message",
    ],
    [
      fileURLToPath(new URL("./english-descriptions.ts", import.meta.url)).replaceAll("\\", "/"),
      "description",
    ],
  ]);
  return {
    name: "nexus-english-catalog",
    enforce: "pre" as const,
    // Package-internal resolver imports use the browser implementation. The explicit
    // @nexus/i18n/resolve entry remains available to synchronous fixture tooling.
    resolveId(source: string, importer?: string) {
      if (source === "./resolve" && importer?.startsWith(srcDirectory)) {
        return srcDirectory + "catalogs.ts";
      }
      return null;
    },
    async load(
      this: { addWatchFile(file: string): void },
      id: string,
      options?: { ssr?: boolean },
    ) {
      const field = fields.get(id);
      if (!field || options?.ssr) return null;
      this.addWatchFile(source);
      const entries = JSON.parse(await readFile(source, "utf8")) as Record<
        string,
        { message: string; description: string }
      >;
      const messages = Object.fromEntries(
        Object.entries(entries).map(([key, entry]) => [key, entry[field]]),
      );
      const projection = `export default ${JSON.stringify(messages)};`;
      // The split campus build starts with English and fills its translation cache on demand.
      return field === "message"
        ? `${projection}\nexport const bundledTranslations = {};`
        : projection;
    },
  };
}
