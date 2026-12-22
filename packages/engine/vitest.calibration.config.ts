import { defineConfig } from "vitest/config";

export default defineConfig({
  // The default reporter prints the table a passing run logs.
  test: { include: ["src/bench/*.calibration.ts"], reporters: ["default"] },
});
