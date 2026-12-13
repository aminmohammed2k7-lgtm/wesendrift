import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { delimiter, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const PORT = 4173;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

function startServer() {
  const child = spawn(
    "node",
    ["scripts/with-app-env.mjs", "vite", "dev", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, VITE_GROK_EXTENSIONS: "0", PATH: `${join(ROOT, "node_modules/.bin")}${delimiter}${process.env.PATH ?? ""}` } },
  );
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    log += chunk.toString();
  });
  return { child, log: () => log };
}

async function waitForServer(child, readLog) {
  const deadline = Date.now() + 40000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(readLog());
    try {
      const response = await fetch(ORIGIN);
      if (response.ok) return;
    } catch {
      /* still booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`dev server did not answer\n${readLog()}`);
}

async function audit(browser, width, height) {
  const errors = [];
  const missing = [];
  const page = await browser.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("response", (response) => {
    if (response.status() === 404) missing.push(response.url());
  });
  await page.setViewportSize({ width, height });
  await page.goto(ORIGIN, { waitUntil: "networkidle" });
  await page.locator("details.scope summary").click();
  await page.getByText("Browser-local architecture, no dosing output").waitFor();
  await page.getByRole("tab", { name: "Evidence" }).click();
  await page.getByRole("heading", { name: "Evidence" }).waitFor({ timeout: 20000 });
  await page.getByText("30 further label permutations").waitFor();
  await page.getByRole("tab", { name: "Chart" }).click();
  for (const name of ["Valve + rifampicin + gomen", "AF + inhibitor + fever", "Valve, opposing drugs, 68-day gap", "Bleeding red flag"]) {
    await page.getByRole("button", { name }).click();
  }
  await page.getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Amharic" }).click();
  await page.getByRole("tab", { name: "ቻርት" }).waitFor();
  await page.getByRole("button", { name: "English" }).click();
  if (width >= 1000) {
    await page.getByRole("tab", { name: "Chart" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.getByRole("tab", { name: "What-if", selected: true }).waitFor();
    await page.keyboard.press("End");
    await page.getByRole("tab", { name: "Yellow book", selected: true }).waitFor();
    await page.keyboard.press("Home");
    await page.getByRole("tab", { name: "Chart", selected: true }).waitFor();
  }
  await page.close();
  assert.deepEqual(errors, [], `console errors at ${width}x${height}: ${errors.join("\n")}`);
  assert.deepEqual(missing, [], `404s at ${width}x${height}: ${missing.join("\n")}`);
}

test("clinic presets, early evidence, Amharic, and red flag stay quiet", async () => {
  const { child, log } = startServer();
  const browser = await chromium.launch({ headless: true });
  try {
    await waitForServer(child, log);
    await audit(browser, 1280, 800);
    await audit(browser, 360, 740);
  } finally {
    await browser.close();
    child.kill("SIGTERM");
  }
});
