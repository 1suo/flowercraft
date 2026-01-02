import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import { nodePolyfills } from "vite-plugin-node-polyfills";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    nodePolyfills({
      // To enable Buffer support (node:buffer)
      protocolImports: true,
    }),
  ],
  server: {
    host: "0.0.0.0",
    port: 5173,
    allowedHosts: ["chronoscopic-nonnomadically-laney.ngrok-free.dev"],
  },
  worker: {
    format: "es",
  },
});
