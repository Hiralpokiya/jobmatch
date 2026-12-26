import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development, Vite forwards /api/* to the Express server on port 4000,
// so the browser talks to one address and we avoid CORS setup.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
});
