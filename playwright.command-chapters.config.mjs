import { defineConfig } from "@playwright/test";
import base from "./playwright.config.mjs";

// Source-rendered app components and browser-executed source effect only.
// No development server, hosted credentials, network loads or deployment.
export default defineConfig({
  ...base,
  testMatch: "nhs-command-chapters.spec.mjs",
  webServer: undefined,
});
