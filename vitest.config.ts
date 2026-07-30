import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    // Default environment is node. Component tests opt into jsdom per file via
    // the `// @vitest-environment jsdom` pragma at the top of the file.
    environment: "node",
    globals: true,
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: [
      "**/node_modules/**",
      // Next.js build output must never be collected as test input.
      "**/.next/**",
      "**/out/**",
      "**/dist/**",
      "**/coverage/**",
    ],
  },
});
