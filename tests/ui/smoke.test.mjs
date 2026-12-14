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
  await page.getByText("No replacement AUROC was invented for that choice.").waitFor();
  await page.getByRole("heading", { name: "Deployment path" }).waitFor();
  await page.getByText("30 further label permutations").waitFor();
  await page.getByText("What is validated").waitFor();
  await page.getByRole("heading", { name: "What would have to be true before a clinic uses the score" }).waitFor();
  await page.getByText("This is a plan, not a result.").waitFor();
  await page.getByRole("tab", { name: "Chart" }).click();
  await page.getByRole("button", { name: "Valve + rifampicin + gomen" }).click();
  await page.getByText("0.60 cut").waitFor();
  await page.getByText("Not a fused clinic score and not a dose.").waitFor();
  await page.getByText("This chart's Rosendaal TTR").waitFor();
  await page.getByText("Published Ethiopian hospital mean TTR is 34.5%").waitFor();
  await page.getByRole("button", { name: "AF + inhibitor + fever" }).click();
  await page.getByText("Age 60 or older").waitFor();
  await page.getByRole("button", { name: "Valve, opposing drugs, 68-day gap" }).click();
  await page.getByText("gap over 45 days").waitFor();
  await page.getByRole("button", { name: "Bleeding red flag" }).click();
  await page.getByRole("alert").waitFor();
  await page.getByText("gap over 45 days").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Valve + rifampicin + gomen" }).click();
  await page.getByRole("spinbutton", { name: "Age (years)" }).fill("31");
  await page.getByText("This chart has been edited. It is no longer one of the four examples.").waitFor();
  assert.equal(await page.getByRole("button", { name: "Valve + rifampicin + gomen" }).getAttribute("aria-pressed"), "false");
  await page.getByRole("button", { name: "Amharic" }).click();
  await page.getByRole("tab", { name: "ቻርት" }).waitFor();
  await page.waitForFunction(() => document.documentElement.lang === "am");
  await page.locator(".tag").evaluate((el) => {
    if (el.scrollHeight > el.clientHeight + 1) throw new Error("Amharic tagline is clipped");
  });
  await page.locator("#main").waitFor();
  await page.getByRole("tab", { name: "ማስረጃ" }).click();
  assert.equal(await page.locator("#chart").count(), 0);
  await page.getByRole("heading", { name: "የፍትሐዊነት ቁራጮች (ሲሙሌተር፣ ከወሰን ውጭ)" }).waitFor();
  await page.getByText("አንዱ ዘር ከ0.50 በላይ ሊሆን ይችላል").waitFor();
  await page.getByText("የ0.60 መቁረጥ ልዩ ነው").waitFor();
  await page.getByRole("tab", { name: "ቻርት" }).click();
  await page.getByRole("button", { name: "English" }).click();
  await page.waitForFunction(() => document.documentElement.lang === "en");
  await page.locator(".tag").evaluate((el) => {
    if (el.scrollHeight > el.clientHeight + 1) throw new Error("tagline is clipped");
  });
  if (width >= 1000) {
    await page.getByRole("tab", { name: "Chart" }).focus();
    await page.keyboard.press("ArrowRight");
    await page.getByRole("tab", { name: "What-if", selected: true }).waitFor();
    await page.keyboard.press("End");
    await page.getByRole("tab", { name: "Yellow book", selected: true }).waitFor();
    await page.keyboard.press("Home");
    await page.getByRole("tab", { name: "Chart", selected: true }).waitFor();
  }
  await page.getByRole("heading", { level: 1 }).waitFor();
  if (width < 500) {
    const scope = page.locator("details.scope").first();
    if ((await scope.getAttribute("open")) !== null) await scope.locator("summary").click();
    await page.evaluate(() => window.scrollTo(0, 0));
    const emergency = await page.locator("#emergency").boundingBox();
    const score = await page.locator(".layout .result").boundingBox();
    assert.ok(emergency && score && emergency.y < score.y, "emergency symptoms should sit above the score on a phone");
    assert.ok(emergency.y < 780, `emergency symptoms were ${emergency.y}px down`);
    const stick = await page.locator(".action-stick").boundingBox();
    const checks = await page.locator("#emergency .check").all();
    let cleared = 0;
    for (const check of checks) {
      const box = await check.boundingBox();
      if (box && stick && box.y + box.height <= stick.y + 1) cleared += 1;
    }
    assert.ok(stick && cleared >= 7, `only ${cleared} symptom checkboxes cleared the bottom bar`);
    assert.equal(await page.locator(".action-stick a").getAttribute("tabindex"), "-1");
    await page.locator(".action-stick").waitFor();
    await page.locator(".tag").evaluate((el) => {
      if (el.scrollHeight > el.clientHeight + 1) throw new Error("tagline is clipped");
    });
    await page.getByRole("button", { name: "Valve, opposing drugs, 68-day gap" }).click();
    await page.evaluate(() => window.scrollTo(0, 0));
    const stickLong = await page.locator(".action-stick").boundingBox();
    const checksLong = await page.locator("#emergency .check").all();
    let clearedLong = 0;
    for (const check of checksLong) {
      const box = await check.boundingBox();
      if (box && stickLong && box.y + box.height <= stickLong.y + 1) clearedLong += 1;
    }
    assert.ok(stickLong && clearedLong >= 7, `long case left only ${clearedLong} symptom checkboxes above the bar`);
    await page.locator(".case-detail").evaluate((el) => {
      if (el.scrollHeight > el.clientHeight + 1) throw new Error("case note is clipped");
    });
  }
  const inrBox = await page.getByRole("heading", { name: "INR log" }).boundingBox();
  const ageBox = await page.getByRole("spinbutton", { name: "Age (years)" }).boundingBox();
  assert.ok(inrBox && ageBox && inrBox.y < ageBox.y);
  await page.getByRole("tab", { name: "Yellow book" }).click();
  const code = `AM-${width}`;
  await page.getByLabel("Clinic code, stored only on this device").fill(code);
  await page.getByRole("button", { name: "Pin this chart" }).click();
  await page.getByRole("list", { name: "Local morning list" }).getByText(code, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Erase local chart" }).click();
  await page.getByText("This deletes the chart saved on this device.").waitFor();
  await page.getByRole("button", { name: "Keep the chart" }).click();
  await page.getByText("This deletes the chart saved on this device.").waitFor({ state: "hidden" });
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
    await audit(browser, 320, 740);
  } finally {
    await browser.close();
    child.kill("SIGTERM");
  }
});
