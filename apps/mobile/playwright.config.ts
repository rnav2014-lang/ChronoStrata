import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:8125";
const chromium = {
  browserName: "chromium" as const,
  launchOptions: { executablePath: process.env.CHROMIUM_PATH },
};

export default defineConfig({
  testDir: "./tests",
  testMatch: "ui.spec.ts",
  timeout: 45_000,
  workers: 2,
  use: {
    baseURL,
    locale: "ru-RU",
    screenshot: "only-on-failure",
  },
  projects: [
    ...[320, 390, 1440].map((width) => ({
      name: "chromium-" + width,
      use: { ...chromium, viewport: { width, height: 900 } },
    })),
    { name: "pixel-web", use: { ...devices["Pixel 7"], ...chromium } },
    {
      name: "iphone-web",
      use: {
        ...devices["iPhone 14"],
        browserName: "webkit",
        launchOptions: { executablePath: process.env.WEBKIT_PATH },
      },
    },
  ],
  webServer: {
    command: "python3 -m http.server 8125 --bind 127.0.0.1 --directory dist",
    url: baseURL + "/index.html",
  },
});
