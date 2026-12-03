import { defineConfig } from "vite";

// Minimal Vite config — Vite handles TypeScript and ESM dependencies out of the box.
// Cloudflare deploys this app at the domain root, so use a root-relative base.
export default defineConfig({
  root: ".",
  base: "/",
  plugins: [],
  server: {
    host: '100.79.209.24',
    port: 5143,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      input: { main: 'index.html', kilala: 'kilala.html' },
    },
    outDir: "dist",
    assetsDir: "assets",
    emptyOutDir: true
  }
});
