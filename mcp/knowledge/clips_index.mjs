// Auteur - Resolved GTA VI Animation Clip Dictionary Index (52,921 dicts / 294,836 clips).
// Lazy-loads the clips of the build that runs (build_data.mjs says which file), when present on disk.
import fs from "node:fs";
import { dataFor, onBuildChange } from "./build_data.mjs";

let cache = null;
let loaded = false;
let from = null;
onBuildChange(() => { cache = null; loaded = false; });

function loadIndex() {
  if (loaded) return cache;
  loaded = true;
  from = dataFor("clips");
  if (!from.build) return null;
  try {
    cache = JSON.parse(fs.readFileSync(from.file, "utf8"));
  } catch {
    cache = null;
  }
  return cache;
}

export function clipsIndexSummary() {
  const idx = loadIndex();
  if (!idx) return { available: false, totalDicts: 0, totalClips: 0 };
  return {
    available: true,
    build: idx.build,
    ...(from.note ? { note: from.note } : {}),
    totalDicts: idx.totalDicts,
    namedDicts: idx.namedDicts,
    totalClips: idx.totalClips,
  };
}

// Get exact clips for a dictionary name (case-insensitive fallback).
export function getDictClips(dictName) {
  const idx = loadIndex();
  if (!idx || !dictName) return null;
  const exact = idx.dicts[dictName];
  if (exact) {
    return {
      dict: dictName,
      clips: exact.map((c) => ({ clip: c[0], duration: c.length > 1 ? c[1] : null })),
    };
  }
  const lower = String(dictName).toLowerCase();
  if (idx.dicts[lower]) {
    return {
      dict: lower,
      clips: idx.dicts[lower].map((c) => ({ clip: c[0], duration: c.length > 1 ? c[1] : null })),
    };
  }
  return null;
}

// Search dictionaries and clip names by space-separated tokens.
export function searchClips(query, { limit = 30, clipsPerDict = 8 } = {}) {
  const idx = loadIndex();
  if (!idx) return { available: false, matches: [] };
  const tokens = String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) return { available: true, totalDicts: idx.totalDicts, totalClips: idx.totalClips, matches: [] };

  const matches = [];
  const dicts = idx.dicts;
  for (const dictName of Object.keys(dicts)) {
    const dLow = dictName.toLowerCase();
    const allInDict = tokens.every((t) => dLow.includes(t));
    const list = dicts[dictName];
    if (allInDict) {
      matches.push({
        dict: dictName,
        clipCount: list.length,
        clips: list.slice(0, clipsPerDict).map((c) => ({ clip: c[0], duration: c.length > 1 ? c[1] : null })),
      });
      if (matches.length >= limit) break;
      continue;
    }
    // Check if tokens match across dictName + clipName
    const remaining = tokens.filter((t) => !dLow.includes(t));
    if (remaining.length) {
      const hitClips = [];
      for (const c of list) {
        const cLow = c[0].toLowerCase();
        if (remaining.every((t) => cLow.includes(t))) {
          hitClips.push({ clip: c[0], duration: c.length > 1 ? c[1] : null });
          if (hitClips.length >= clipsPerDict) break;
        }
      }
      if (hitClips.length) {
        matches.push({ dict: dictName, clipCount: list.length, matchedClips: hitClips });
        if (matches.length >= limit) break;
      }
    }
  }
  return { available: true, query, returned: matches.length, matches };
}
