import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import cameraPlugin from "./camera-plugin.mjs";
import { fileURLToPath } from "node:url";

// The 3D menu is served by the Cloudflare Worker under /menu/ on the same domain as the games.
export default defineConfig({
  base: "/menu/",
  plugins: [cameraPlugin(), react(), tailwind()],
  build: {
    rolldownOptions: {
      input: ["./index.html", "./admin/index.html"].map((file) =>
        fileURLToPath(new URL(file, import.meta.url)),
      ),
    },
    assetsDir: "viewer",
    chunkSizeWarningLimit: 1200,
  },
});
