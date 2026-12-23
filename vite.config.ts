import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  // Несуществующий файл модели должен давать 404, а не страницу приложения
  appType: "mpa",
  base: "./",
  plugins: [react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  worker: { format: "es" },
  server: { host: "127.0.0.1", port: 5180, strictPort: true },
});
