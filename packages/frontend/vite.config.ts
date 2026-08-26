import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import * as path from "path";

// The whole monorepo shares one .env at the root, so point Vite at it.
export default defineConfig(({ mode }) => {
  const rootEnvDir = path.resolve(__dirname, "../..");
  const env = loadEnv(mode, rootEnvDir, "VITE_");

  return {
    plugins: [react(), tailwindcss()],
    envDir: rootEnvDir,
    define: {
      // Surface the vars explicitly so a missing .env fails loudly at build time.
      "import.meta.env.VITE_CHAIN_ID": JSON.stringify(env.VITE_CHAIN_ID ?? "133"),
    },
    server: { port: 5173 },
  };
});
