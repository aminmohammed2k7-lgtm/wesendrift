import type { ChartInput } from "./engine.ts";

const DB = "wesendrift";
const STORE = "kv";
const KEY = "chart";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveChart(chart: ChartInput): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(chart, KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function loadChart(): Promise<ChartInput | null> {
  const db = await openDb();
  const value = await new Promise<ChartInput | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(KEY);
    req.onsuccess = () => resolve((req.result as ChartInput | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return value;
}

export async function wipeChart(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export function exportJson(chart: ChartInput): string {
  return JSON.stringify(chart, null, 2);
}

export function parseImport(text: string): ChartInput {
  const data = JSON.parse(text) as ChartInput;
  if (!data || !Array.isArray(data.inrs) || typeof data.age !== "number") {
    throw new Error("This file is not a WesenDrift chart.");
  }
  return data;
}

/** Neutralize spreadsheet formula injection if a cell is later opened in Excel. */
export function csvCell(value: string | number): string {
  const text = String(value);
  const guarded = /^[=+\-@]/.test(text) ? `'${text}` : text;
  if (/[",\n]/.test(guarded)) return `"${guarded.replaceAll('"', '""')}"`;
  return guarded;
}
