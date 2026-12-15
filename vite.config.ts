import { resolve } from "node:path";
import { statSync } from "node:fs";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import legacyAdMedia from "./src/domain/legacy-ad-media.json";

export default defineConfig(({ command }) => ({
  resolve: {
    tsconfigPaths: true,
    alias: {
      "@": resolve(process.cwd(), "src"),
    },
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
    ignoreOutdatedRequests: true,
  },
  css: {
    transformer: "lightningcss",
  },
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [
    {
      name: "trinity-ad-media-readiness",
      configResolved(config) {
        if (config.env["VITE_TRINITY_AD_MEDIA_READY"] !== "true") return;
        if (!config.publicDir) throw new Error("Trinity Ad requires a public media directory");
        for (const [name, entry] of Object.entries(legacyAdMedia)) {
          const file = statSync(resolve(config.publicDir, "trinity-ad", name));
          if (!file.isFile() || file.size !== entry.bytes)
            throw new Error("Missing or invalid original Trinity Ad media: " + name);
        }
      },
    },
    tailwindcss(),
    tanstackStart({
      importProtection: {
        behavior: "error",
        client: {
          files: ["**/server/**"],
          specifiers: ["server-only"],
        },
      },
      server: {
        entry: "server",
      },
    }),
    ...(command === "build"
      ? [
          nitro({
            defaultPreset: "cloudflare-module",
          }),
        ]
      : []),
    viteReact(),
  ],
}));
