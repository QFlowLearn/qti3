import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// Pages previews this revision. Standalone builds use the pinned npm packages.
const packages = fileURLToPath(new URL("../../packages/", import.meta.url));
export default defineConfig({
  resolve: {
    alias: {
      "@longsightgroup/qti3-player": packages + "player/dist/index.js",
      "@longsightgroup/qti3-core": packages + "core/dist/index.js",
      "@longsightgroup/qti3-fixtures": packages + "fixtures",
    },
  },
});
