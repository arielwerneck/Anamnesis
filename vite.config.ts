import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { deny: ["**/data/**", "**/.git/**", "**/.env*", "**/*.{crt,pem}"] },
    proxy: {
      "/api": {
        target: "http://localhost:3847",
        changeOrigin: true,
      },
      "/ws": {
        target: "ws://localhost:3847",
        ws: true,
      },
    },
  },
  build: {
    outDir: "dist/web",
    emptyOutDir: true,
  },
});
