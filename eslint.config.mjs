import eslint from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["node_modules/**", "dist/**", ".cache/**", "coverage/**"] },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  { files: ["src/**/*.tsx"], ...reactHooks.configs.flat.recommended },
);
