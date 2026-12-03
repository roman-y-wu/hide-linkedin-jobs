#!/usr/bin/env node
/**
 * Local development sync server
 * Listens for storage updates from the extension and saves them to a JSON file
 *
 * Usage: node scripts/sync-server.js
 */

import http from "http";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_FILE =
  process.env.SYNC_DATA_FILE ??
  path.join(__dirname, "../extension/chrome/data/blocked-values.json");
const PORT = Number(process.env.SYNC_PORT ?? 3847);
// Bumped when the key format changes, so the extension can detect an outdated server
const SCHEMA = 2;

// Ensure data directory exists
const dataDir = path.dirname(DATA_FILE);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Initialize data file if it doesn't exist
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify({}, null, 2));
}

function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

// Blocked-values keys look like "linkedIn.company.blocked" (not ".blocked.backup")
function isBlockedValuesKey(key) {
  return key.endsWith(".blocked");
}

// Pre-10.0 key names, e.g. JobAttributeManager.linkedIn.companyName.blockedJobAttributeValues
const LEGACY_ATTRIBUTE_IDS = {
  companyName: "company",
  promotionalStatus: "promoted",
  keyword: "keyword",
  job: "job",
};

function toCurrentKeys(values) {
  const current = {};
  for (const [key, list] of Object.entries(values)) {
    const legacy = key.match(
      /^JobAttributeManager\.(\w+)\.(\w+)\.blockedJobAttributeValues$/
    );
    const newKey = legacy
      ? `${legacy[1]}.${LEGACY_ATTRIBUTE_IDS[legacy[2]] ?? legacy[2]}.blocked`
      : key;
    if (!isBlockedValuesKey(newKey) || !Array.isArray(list)) continue;
    current[newKey] = [...(current[newKey] ?? []), ...list];
  }
  return current;
}

function readDataFile() {
  try {
    return toCurrentKeys(JSON.parse(fs.readFileSync(DATA_FILE, "utf8")));
  } catch {
    return {};
  }
}

function writeDataFile(data) {
  const tempFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(data, null, 2) + "\n");
  fs.renameSync(tempFile, DATA_FILE);
}

/**
 * Merge incoming blocked values into the saved ones.
 * Every incoming value is added; a saved value is only dropped when the
 * extension reports it as explicitly unblocked (`removed`).
 */
function mergeBlockedValues(saved, values, removed) {
  const merged = {};
  const keys = new Set(
    [...Object.keys(saved), ...Object.keys(values)].filter(isBlockedValuesKey)
  );
  let added = 0;
  let dropped = 0;

  for (const key of [...keys].sort()) {
    const before = new Set(saved[key] ?? []);
    const after = new Set([...before, ...(values[key] ?? [])]);
    for (const value of removed[key] ?? []) after.delete(value);
    for (const value of after) if (!before.has(value)) added++;
    for (const value of before) if (!after.has(value)) dropped++;
    merged[key] = [...after].sort();
  }

  return { merged, added, dropped };
}

function handleSync(req, res) {
  let body = "";

  req.on("data", (chunk) => {
    body += chunk.toString();
  });

  req.on("end", () => {
    try {
      const data = JSON.parse(body);
      // Older extension builds post the whole storage object
      const values = toCurrentKeys(data.values ?? data);
      const removed = toCurrentKeys(data.removed ?? {});

      const { merged, added, dropped } = mergeBlockedValues(
        readDataFile(),
        values,
        removed
      );
      if (added || dropped) writeDataFile(merged);

      const timestamp = new Date().toLocaleTimeString();
      const counts = Object.values(merged)
        .map((list) => list.length)
        .join(" / ");
      console.log(
        `[${timestamp}] Synced: +${added} -${dropped} (totals ${counts})`
      );

      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ success: true, schema: SCHEMA, added, removed: dropped })
      );
    } catch (error) {
      console.error("Sync error:", error.message);
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ success: false, error: error.message }));
    }
  });
}

const server = http.createServer((req, res) => {
  setCorsHeaders(res);

  if (req.method === "OPTIONS") {
    res.writeHead(200);
    res.end();
    return;
  }

  if (req.method === "POST" && req.url === "/sync") {
    handleSync(req, res);
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`\n🔄 Sync server running at http://127.0.0.1:${PORT}`);
  console.log(`📁 Saving to: ${DATA_FILE}\n`);
  console.log("Waiting for extension sync...\n");
});
