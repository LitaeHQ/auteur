#!/usr/bin/env node
// Builds mcp/knowledge/data/clips-1794606036.json by resolving all 64-bit RPF9 dictionary hashes
// in clips-1794606036.tsv against dicts.json using vicerpf's name64 hasher.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DICTS_PATH = path.join(ROOT, "mcp", "knowledge", "data", "dicts.json");
const TSV_PATH = path.join(ROOT, "mcp", "knowledge", "data", "clips-1794606036.tsv");
const OUT_PATH = path.join(ROOT, "mcp", "knowledge", "data", "clips-1794606036.json");
const VICERPF = path.join(ROOT, "tools", "ext", "vicerpf", "vicerpf-v0.3.3-windows-x64", "vicerpf.exe");

if (!fs.existsSync(TSV_PATH)) {
  console.error("Missing", TSV_PATH);
  process.exit(1);
}
if (!fs.existsSync(VICERPF)) {
  console.error("Missing", VICERPF);
  process.exit(1);
}

const t0 = Date.now();
const dicts = JSON.parse(fs.readFileSync(DICTS_PATH, "utf8"));
const hashToName = new Map();

// Batch vicerpf hash name64 calls keeping command line well under Windows 32KB limit.
const MAX_CMD = 24000;
let batch = [];
let batchChars = 0;
const flushBatch = () => {
  if (!batch.length) return;
  const out = execFileSync(VICERPF, ["hash", "name64", ...batch], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const lines = out.trim().split(/\r?\n/);
  if (lines.length !== batch.length) {
    throw new Error(`vicerpf returned ${lines.length} hashes for ${batch.length} names`);
  }
  for (let i = 0; i < batch.length; i++) {
    const h = lines[i].trim().toLowerCase().replace(/^0x/, "hash_");
    hashToName.set(h, batch[i]);
  }
  batch = [];
  batchChars = 0;
};

for (const name of dicts) {
  if (typeof name !== "string" || !name) continue;
  if (batch.length >= 250 || batchChars + name.length + 3 > MAX_CMD) flushBatch();
  batch.push(name);
  batchChars += name.length + 3;
}
flushBatch();
console.log(`Hashed ${hashToName.size} dictionary names in ${Date.now() - t0}ms`);

const raw = fs.readFileSync(TSV_PATH, "utf8");
const lines = raw.split(/\r?\n/);
const byDict = Object.create(null);
let totalClips = 0;
let namedClips = 0;
let namedDicts = 0;
let hashedDicts = 0;

for (let i = 1; i < lines.length; i++) {
  const line = lines[i];
  if (!line) continue;
  const cols = line.split("\t");
  const rawDict = cols[0];
  if (!rawDict) continue;
  const resolved = hashToName.get(rawDict.toLowerCase());
  const dictKey = resolved || rawDict;
  let clip = cols[1] || "";
  // Normalize "pack:/foo.clip" -> "foo"
  clip = clip.replace(/^pack:\//i, "").replace(/\.clip$/i, "");
  const dur = cols[8] ? Number(Number(cols[8]).toFixed(3)) : null;

  let arr = byDict[dictKey];
  if (!arr) {
    arr = [];
    byDict[dictKey] = arr;
    if (resolved) namedDicts++;
    else hashedDicts++;
  }
  arr.push(dur !== null && Number.isFinite(dur) ? [clip, dur] : [clip]);
  totalClips++;
  if (resolved) namedClips++;
}

const outObj = {
  build: 1794606036,
  totalDicts: namedDicts + hashedDicts,
  namedDicts,
  hashedDicts,
  totalClips,
  namedClips,
  dicts: byDict,
};

fs.writeFileSync(OUT_PATH, JSON.stringify(outObj));
const mb = (fs.statSync(OUT_PATH).size / (1024 * 1024)).toFixed(2);
console.log(
  `Wrote ${OUT_PATH} (${mb} MB) in ${Date.now() - t0}ms — ` +
  `${namedDicts} named dicts (${namedClips} clips) + ${hashedDicts} hashed dicts (${totalClips - namedClips} clips)`
);
