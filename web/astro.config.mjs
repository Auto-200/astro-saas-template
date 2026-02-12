import node from "@astrojs/node";
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [mdx(), react()],
  vite: {
    plugins: [tailwindcss()],
    optimizeDeps: {
      include: ["marked"]
    },
    ssr: {
      external: ["node:path", "node:fs/promises", "node:url", "node:crypto"]
    },
    server: {
      proxy: {
        "/api": {
          target: "http://localhost:3000",
          changeOrigin: true,
          secure: false
        },
        "/media": {
          target: "http://localhost:3000",
          changeOrigin: true,
          secure: false
        }
      }
    }
  },
  server: {
    host: true,
    port: 4321,
    allowedHosts: true
  }
});
