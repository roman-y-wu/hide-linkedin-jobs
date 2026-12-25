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
// Outside extension/chrome, so copies are never packaged with the extension
const BACKUP_DIR =
  process.env.SYNC_BACKUP_DIR ?? path.join(__dirname, "../.sync-backups");
const PORT = Number(process.env.SYNC_PORT ?? 3847);
const MAX_BODY_BYTES = 5 * 1024 * 1024;
// Dropping more values than this in one sync keeps a copy of the file first
const BULK_DROP = 10;
const MAX_BACKUPS = 20;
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

const log = (message) => console.log(`${new Date().toISOString()} ${message}`);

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
    const strings = list.filter((value) => typeof value === "string" && value);
    current[newKey] = [...(current[newKey] ?? []), ...strings];
  }
  return current;
}

// Only a missing file counts as empty. Any other problem (merge conflict, typo,
// permissions) throws, so that the file is never overwritten with less.
function readDataFile() {
  let text;
  try {
    text = fs.readFileSync(DATA_FILE, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
  const data = JSON.parse(text);
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw new Error("the file does not hold a JSON object");
  for (const [key, list] of Object.entries(data))
    if (isBlockedValuesKey(key) && !Array.isArray(list))
      throw new Error(`"${key}" is not a list`);
  return toCurrentKeys(data);
}

function backUpDataFile() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const time = new Date().toISOString().replaceAll(":", "-");
  const backup = path.join(BACKUP_DIR, `blocked-values-${time}.json`);
  fs.copyFileSync(DATA_FILE, backup);
  const backups = fs
    .readdirSync(BACKUP_DIR)
    .filter((name) => /^blocked-values-.+\.json$/.test(name))
    .sort();
  for (const name of backups.slice(0, -MAX_BACKUPS))
    fs.rmSync(path.join(BACKUP_DIR, name), { force: true });
  return backup;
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
  const added = {};
  const dropped = {};

  for (const key of [...keys].sort()) {
    const before = new Set(saved[key] ?? []);
    const after = new Set([...before, ...(values[key] ?? [])]);
    for (const value of removed[key] ?? []) after.delete(value);
    added[key] = [...after].filter((value) => !before.has(value));
    dropped[key] = [...before].filter((value) => !after.has(value));
    merged[key] = [...after].sort();
  }

  return { merged, added, dropped };
}

const count = (lists) => Object.values(lists).flat().length;

function logChanges(merged, added, dropped) {
  const totals = Object.values(merged)
    .map((list) => list.length)
    .join(" / ");
  log(`Synced: +${count(added)} -${count(dropped)} (totals ${totals})`);
  for (const [sign, lists] of [
    ["+", added],
    ["-", dropped],
  ])
    for (const [key, list] of Object.entries(lists))
      if (list.length) log(`  ${sign} ${key}: ${JSON.stringify(list)}`);
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function refuse(res, status, error) {
  log(`Refused (${status}): ${error}`);
  sendJson(res, status, { success: false, error });
}

function sync(body, res) {
  let values, removed;
  try {
    const data = JSON.parse(body);
    // Older extension builds post the whole storage object
    values = toCurrentKeys(data.values ?? data);
    removed = toCurrentKeys(data.removed ?? {});
  } catch (error) {
    refuse(res, 400, error.message);
    return;
  }

  let saved;
  try {
    saved = readDataFile();
  } catch (error) {
    refuse(res, 500, `${DATA_FILE} is unreadable, left as is: ${error.message}`);
    return;
  }

  try {
    const { merged, added, dropped } = mergeBlockedValues(
      saved,
      values,
      removed
    );
    if (count(dropped) > BULK_DROP)
      log(`Bulk removal, previous file kept in ${backUpDataFile()}`);
    if (count(added) || count(dropped)) {
      writeDataFile(merged);
      logChanges(merged, added, dropped);
    }
    sendJson(res, 200, {
      success: true,
      schema: SCHEMA,
      added: count(added),
      removed: count(dropped),
    });
  } catch (error) {
    refuse(res, 500, error.message);
  }
}

function handleSync(req, res) {
  let chunks = [];
  let size = 0;

  req.on("data", (chunk) => {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    else chunks = [];
  });

  req.on("end", () => {
    // Only now: a reply while the body is still arriving can get lost
    if (size > MAX_BODY_BYTES) {
      refuse(res, 413, "request body is too large");
      return;
    }
    // Decoded in one go: a chunk can end in the middle of an accented letter
    sync(Buffer.concat(chunks).toString("utf8"), res);
  });
}

const server = http.createServer((req, res) => {
  const { origin = "", host, "content-type": type = "" } = req.headers;
  res.setHeader("Vary", "Origin");

  // Any website can send requests to this port, but it cannot fake its Origin.
  // Any extension is accepted: the id of an unpacked one depends on its folder.
  if (
    !origin.startsWith("chrome-extension://") ||
    host !== `127.0.0.1:${server.address().port}`
  ) {
    refuse(
      res,
      403,
      `origin ${JSON.stringify(origin)}, host ${JSON.stringify(host)}`
    );
    return;
  }

  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.writeHead(200);
    res.end();
    return;
  }

  if (req.method === "POST" && req.url === "/sync") {
    if (!/^application\/json\s*(;|$)/i.test(type)) {
      refuse(res, 415, "Content-Type must be application/json");
      return;
    }
    handleSync(req, res);
    return;
  }

  res.writeHead(404);
  res.end("Not found");
});

server.on("error", (error) => {
  log(
    error.code === "EADDRINUSE"
      ? `Port ${PORT} is already in use: another sync server is probably running`
      : `Server error: ${error.message}`
  );
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  log(`Sync server running at http://127.0.0.1:${server.address().port}`);
  log(`Saving to ${DATA_FILE}`);
});
