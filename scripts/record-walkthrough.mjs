/**
 * Record the README 90 second judge walkthrough.
 * Not part of npm test. Re-run when the clinic script changes.
 */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { delimiter, join } from "node:path";
import { chromium } from "playwright";

const PORT = 4174;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const ROOT = new URL("..", import.meta.url).pathname;
const OUT = join(ROOT, "public/judge-walkthrough.webm");
const DIR = "/tmp/wd-walkthrough";

function startServer() {
  return spawn(
    "node",
    ["scripts/with-app-env.mjs", "vite", "dev", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        VITE_GROK_EXTENSIONS: "0",
        PATH: `${join(ROOT, "node_modules/.bin")}${delimiter}${process.env.PATH ?? ""}`,
      },
    },
  );
}

const child = startServer();
let log = "";
child.stdout.on("data", (chunk) => {
  log += chunk.toString();
});
child.stderr.on("data", (chunk) => {
  log += chunk.toString();
});

async function waitForServer() {
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(log);
    try {
      const response = await fetch(ORIGIN);
      if (response.ok) return;
    } catch {
      /* booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(log);
}

mkdirSync(DIR, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  await waitForServer();
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: DIR, size: { width: 1280, height: 800 } },
  });
  const page = await context.newPage();
  await page.goto(ORIGIN, { waitUntil: "networkidle" });
  await page.getByText("Local model ready").waitFor({ timeout: 20000 });
  await page.getByRole("button", { name: "Valve + rifampicin + gomen" }).click();
  await page.getByText("Sub-therapeutic").first().waitFor();
  await page.locator(".waterfall").scrollIntoViewIfNeeded();
  await page.waitForTimeout(14000);
  await page.getByRole("button", { name: "Amharic" }).click();
  await page.getByRole("tab", { name: "ቻርት" }).waitFor();
  await page.waitForTimeout(10000);
  await page.getByRole("button", { name: "ቫልቭ፣ ተቃራኒ መድኃኒቶች፣ 68 ቀን" }).click();
  await page.locator(".uncertain").first().waitFor();
  await page.locator(".limits").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(8000);
  await page.locator(".set").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(8000);
  await page.getByRole("button", { name: "የደም መፍሰስ አደጋ ምልክት" }).click();
  await page.getByRole("alert").first().waitFor();
  await page.waitForTimeout(12000);
  await page.getByRole("tab", { name: "ማስረጃ" }).click();
  await page.getByRole("heading", { name: "የማሰማራት መንገድ" }).waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(5000);
  await page.getByText("30 further label permutations").waitFor();
  await page.evaluate(async () => {
    const scroller = document.scrollingElement;
    const started = Date.now();
    while (Date.now() - started < 26000) {
      scroller.scrollBy(0, 3);
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  });
  await page.waitForTimeout(12000);
  const video = page.video();
  await context.close();
  await video.saveAs(OUT);
  console.log("wrote", OUT);
} finally {
  await browser.close();
  child.kill("SIGTERM");
}
