import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import netlify from "@netlify/vite-plugin-tanstack-start";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";

// Workers Builds sets WORKERS_CI=1. Netlify keeps the Netlify adapter.
const deployingToCloudflare = process.env.WORKERS_CI === "1";

export default defineConfig({
  // Keep Supabase out of the Netlify SSR bundle so cold starts stay fast.
  // The Cloudflare plugin rejects resolve.external on the Worker environment.
  ...(deployingToCloudflare
    ? {}
    : {
        ssr: {
          external: ["@supabase/supabase-js"],
        },
      }),
  plugins: [
    // The host adapter must run before tanstackStart().
    // Netlify emits the SSR handler to .netlify/v1/functions/server.mjs.
    // Cloudflare emits a Worker bundle that wrangler deploy can publish.
    deployingToCloudflare ? cloudflare({ viteEnvironment: { name: "ssr" } }) : netlify(),
    tanstackStart(),
    react(),
    tailwindcss(),
    tsconfigPaths({ ignoreConfigErrors: true }),
  ],
});
