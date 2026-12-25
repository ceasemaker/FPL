import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const apiTarget = env.VITE_API_BASE_URL ?? "http://localhost:8000";

  return {
    plugins: [react()],
    resolve: {
      alias: {
        // The Amplitude "unified" bundle (session replay, experiments) is no
        // longer installed. Anything still importing `track` from it gets our
        // own small wrapper instead of a broken build. Here for branches that
        // were in flight when the package was removed; delete this and the
        // matching "paths" line in tsconfig.json once those have merged.
        "@amplitude/unified": fileURLToPath(new URL("./src/lib/analytics.ts", import.meta.url)),
      },
    },
    server: {
      port: 5173,
      proxy: {
        "/api": {
          target: apiTarget,
          changeOrigin: true,
          secure: false,
        },
      },
    },
    preview: {
      port: parseInt(env.PORT || "5173"),
      host: true,
      strictPort: false, // Allow Render to use alternative port if needed
      allowedHosts: [
        'fpl-pulse-frontend.onrender.com',
        '.onrender.com',
        'www.aerofpl.net',
        'aerofpl.net',
        '.aerofpl.net',
      ],
      proxy: {
        "/api": {
          target: env.VITE_API_URL || "https://fpl-pulse-web.onrender.com",
          changeOrigin: true,
          secure: false,
        },
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            react: ["react", "react-dom", "react-router-dom"],
          },
        },
      },
    },
  };
});
