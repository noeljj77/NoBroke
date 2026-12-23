import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "test-results", "**/.wrangler", "worker/worker-configuration.d.ts"] },
  js.configs.recommended,
  tseslint.configs.strict,
  { files: ["**/*.mjs"], languageOptions: { globals: globals.node } },
  { files: ["src/sw.js"], languageOptions: { globals: globals.serviceworker } },
  { files: ["src/**/*.{ts,tsx}"], ...reactHooks.configs.flat.recommended },
  { files: ["src/**/*.{ts,tsx}"], languageOptions: { globals: globals.browser } },
);
