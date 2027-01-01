import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "/painel-cripto-bot-7/",
  build: {
    sourcemap: false,
    target: "es2020",
  },
});
