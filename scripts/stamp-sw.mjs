import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { renderServiceWorker } from "./render-sw.mjs";

function listFiles(dir, root, out) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) listFiles(path, root, out);
    else out.push(`/${relative(root, path).split("\\").join("/")}`);
  }
}

const root = join(process.cwd(), ".vercel/output/static");
if (!existsSync(root)) {
  console.error("stamp-sw: missing .vercel/output/static");
  process.exit(1);
}
const files = [];
listFiles(root, root, files);
const precache = files.filter(
  (file) => file !== "/sw.js" && !file.endsWith(".map") && !file.endsWith(".webm"),
);
if (!precache.includes("/")) precache.unshift("/");
const hash = createHash("sha256").update(precache.slice().sort().join("\n")).digest("hex").slice(0, 12);
writeFileSync(join(root, "sw.js"), renderServiceWorker(precache, `wesendrift-${hash}`));
console.log(`stamp-sw ${precache.length} files wesendrift-${hash}`);
