// Vite config for the trader web app (D20). Every page gets the docs' entry headers for
// Chromium, which make the page cross-origin isolated through Document-Isolation-Policy.
// fiber-js needs that for SharedArrayBuffer (D23). Cloudflare Pages sends the same from public/_headers.
// Headers: https://www.fiber.world/docs/build/sdk/wasm-node ("Recommended DIP entry headers")
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const ISOLATION_HEADERS = {
  "Document-Isolation-Policy": "isolate-and-credentialless",
  "Cross-Origin-Resource-Policy": "cross-origin",
};

// 127.0.0.1 counts as a secure context, which isolation needs, and keeps the server off the network.
// The dev server may also serve ../swap, whose pure modules the app shares (D23).
// Two pages (D38): the landing page at / and the app at /app/. Vite's "Multi-Page App" guide
// (https://vite.dev/guide/build); the top-level input is used in dev and build, relative to this folder.
export default defineConfig({
  input: { main: "index.html", app: "app/index.html" },
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    headers: ISOLATION_HEADERS,
    fs: { allow: [".", "../swap"] },
    // The swap service (npm run service), at /api on the page's own address (Vite: server.proxy).
    proxy: { "/api": { target: "http://127.0.0.1:8300", rewrite: (path) => path.replace(/^\/api/, "") } },
  },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true, headers: ISOLATION_HEADERS },
});
