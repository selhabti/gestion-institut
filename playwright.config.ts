import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";

// Charge .env.e2e dans process.env avant toute lecture par les helpers.
try {
  const raw = readFileSync(resolve(process.cwd(), ".env.e2e"), "utf8");
  for (const ligne of raw.split(/\r?\n/)) {
    const t = ligne.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i <= 0) continue;
    const cle = t.slice(0, i).trim();
    let valeur = t.slice(i + 1).trim();
    if (
      (valeur.startsWith('"') && valeur.endsWith('"')) ||
      (valeur.startsWith("'") && valeur.endsWith("'"))
    ) {
      valeur = valeur.slice(1, -1);
    }
    if (process.env[cle] === undefined) process.env[cle] = valeur;
  }
} catch {
  // .env.e2e absent : les helpers produiront une erreur explicite.
}

const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:5173";
const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(baseURL);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 180_000,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "on",
    video: "on",
    screenshot: "only-on-failure",
  },
  webServer: isLocal
    ? {
        command: "npx vite --mode e2e --port 5173 --strictPort",
        url: "http://localhost:5173",
        reuseExistingServer: false,
        timeout: 180_000,
      }
    : undefined,
});
