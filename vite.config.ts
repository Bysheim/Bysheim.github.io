import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// set base til "/<reponamn>/"
export default defineConfig({
  base: "/",
  plugins: [react()],
});

