import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { VitePWA } from "vite-plugin-pwa";
import { brand } from "../../../brand.config";
import tailwindcss from "@tailwindcss/vite";
import { englishCatalogPlugin } from "../../packages/i18n/vite/english-catalog";
import { nexusAliases } from "../../vite.aliases";

const appDir = path.dirname(fileURLToPath(import.meta.url));
const mocksSrc = path.join(appDir, "..", "..", "packages", "mocks", "src");

/** Manifest colours come from the theme tokens at build time — no colour literal here (D7). */
const tokens = JSON.parse(
  readFileSync(
    path.join(appDir, "..", "..", "packages", "ui-core", "src", "theme", "tokens.json"),
    "utf-8",
  ),
) as { color: { tokens: { name: string; value: { light: string } }[] } };
const token = (name: string) => tokens.color.tokens.find((t) => t.name === name)?.value.light;

export default defineConfig(({ mode }) => {
  // `--mode review` = the Stage 1 review build (`pnpm review:start`, e2e): production build on mock data.
  if (mode === "review") process.env["VITE_DATA_MODE"] ??= "mock";
  // `pnpm dev:real` (NEX-060): the app talks to the backend on 127.0.0.1:8000 through the proxy below.
  if (mode === "real") process.env["VITE_DATA_MODE"] ??= "real";
  return {
    plugins: [
      englishCatalogPlugin(),
      tailwindcss(),
      react(),
      VitePWA({
        registerType: "prompt",
        injectRegister: false,
        // Own worker (src/sw/sw.ts) so mock builds can host MSW in the same worker (NEX-038).
        strategies: "injectManifest",
        srcDir: "src/sw",
        filename: "sw.ts",
        manifest: {
          name: brand.products.campus.name,
          short_name: brand.products.campus.short,
          description: brand.products.campus.description,
          start_url: "/",
          display: "standalone",
          theme_color: token("brand-primary"),
          background_color: token("bg-surface"),
          icons: [
            { src: brand.logo.icon192, sizes: "192x192", type: "image/png" },
            { src: brand.logo.icon512, sizes: "512x512", type: "image/png" },
            {
              src: brand.logo.iconMaskable512,
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
          ],
        },
        injectManifest: {
          globPatterns: ["**/*.{js,css,html,woff2,svg,png,ico}"],
          // The MSW worker is a dev/demo tool, never part of the precache (mock builds import it instead).
          // The map needs a connection for its data, so its library is fetched only when a map opens (NEX-875).
          globIgnores: ["**/mockServiceWorker.js", "**/mapLibrary-*", "**/maplibre-gl-worker-*"],
          rollupFormat: "iife",
        },
      }),
    ],
    resolve: {
      // Subpath entries first: aliases match by prefix, in order.
      alias: {
        "@nexus/mocks/browser": path.join(mocksSrc, "browser.ts"),
        "@nexus/mocks/node": path.join(mocksSrc, "node.ts"),
        ...nexusAliases,
      },
    },
    build: {
      rollupOptions: {
        output: {
          // The English texts grow with every screen. In a file of their own they keep the main file below the
          // offline limit of 2 MiB, and an update of the code does not download them again (NEX-857).
          manualChunks: (id) => (id.includes("i18n/vite/english-messages") ? "english" : undefined),
          // Not every web server knows `.mjs` as a script, and a worker with another type is refused (NEX-875).
          assetFileNames: (asset) =>
            asset.names.some((name) => name.endsWith(".mjs"))
              ? "assets/[name]-[hash].js"
              : "assets/[name]-[hash][extname]",
        },
      },
    },
    server: {
      port: 3100,
      host: "127.0.0.1",
      // Real mode (NEX-060): the backend is same-origin through this proxy, so its cookies just work.
      ...(process.env["VITE_DATA_MODE"] === "real" || mode === "real"
        ? {
            proxy: {
              // `NEXUS_API_URL` when 8000 is taken on this machine (NEX-197); the backend then runs with `NEXUS_PORT`.
              "/api": {
                target: process.env["NEXUS_API_URL"] ?? "http://127.0.0.1:8000",
                changeOrigin: false,
              },
              // Websites of schools (NEX-697).
              "/site": {
                target: process.env["NEXUS_API_URL"] ?? "http://127.0.0.1:8000",
                changeOrigin: false,
              },
            },
          }
        : {}),
    },
    test: {
      globals: true,
      environment: "jsdom",
      setupFiles: "./src/test/setup.ts",
      // Per-test limit above the 10 s wait in setup.ts (NEX-093); soft time budgets are unchanged.
      testTimeout: 20_000,
      alias: { "virtual:pwa-register": path.join(appDir, "src", "pwa", "pwaRegisterStub.ts") },
    },
  };
});
