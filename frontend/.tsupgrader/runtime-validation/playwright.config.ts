import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "..\\..\\src",
  webServer: {
    command: "node node_modules\\next\\dist\\bin\\next dev -p 3320 -H 127.0.0.1",
    cwd: process.cwd(),
    url: "http://127.0.0.1:3320",
    timeout: 120000,
    reuseExistingServer: false,
  },
});
