/**
 * Development sync module
 * Syncs blocked values to the local dev server (scripts/sync-server.js),
 * which saves them to data/blocked-values.json in the source code.
 *
 * The server merges what it receives into the file instead of overwriting it:
 * every value blocked in the extension is added, and a value is only removed
 * from the file when it was explicitly unblocked here. Unblocks that happen
 * while the server is down are kept in IndexedDB until the next sync: extension
 * storage is synced and cleaned up, and session storage is lost on a reload.
 */

import { debounce } from "./utilities.js";

const DEV_SERVER_URL = "http://127.0.0.1:3847/sync";
const PENDING_REMOVALS_KEY = "devSyncPendingRemovals";
const SERVER_SCHEMA = 2; // must match SCHEMA in scripts/sync-server.js

// Blocked-values keys look like "linkedIn.company.blocked" (not ".blocked.backup")
const isBlockedValuesKey = (key) => key.endsWith(".blocked");

// Serialize read-modify-write access to the pending removals
let queue = Promise.resolve();
const enqueue = (task) => (queue = queue.then(task, task));

const asPromise = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const usePendingRemovals = async (mode, getRequest) => {
  const opening = indexedDB.open("dev-sync", 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore("values");
  const database = await asPromise(opening);
  try {
    const store = database.transaction("values", mode).objectStore("values");
    return await asPromise(getRequest(store));
  } finally {
    database.close();
  }
};

const getPendingRemovals = async () =>
  (await usePendingRemovals("readonly", (store) =>
    store.get(PENDING_REMOVALS_KEY),
  )) ?? {};

const setPendingRemovals = (removals) =>
  usePendingRemovals("readwrite", (store) =>
    store.put(removals, PENDING_REMOVALS_KEY),
  );

const recordRemovals = (changes) =>
  enqueue(async () => {
    const removals = await getPendingRemovals();
    for (const [key, change] of Object.entries(changes)) {
      // A deleted key (storage cleanup, migration, sync) is not an unblock:
      // only count values dropped from a list that still exists.
      if (!isBlockedValuesKey(key) || !Object.hasOwn(change, "newValue"))
        continue;
      const { oldValue = [], newValue } = change;
      if (!Array.isArray(oldValue) || !Array.isArray(newValue)) continue;
      const added = new Set(newValue);
      const removed = oldValue.filter((value) => !added.has(value));
      const pending = new Set([...(removals[key] ?? []), ...removed]);
      for (const value of added) pending.delete(value);
      if (pending.size) removals[key] = [...pending];
      else delete removals[key];
    }
    await setPendingRemovals(removals);
  });

const clearSentRemovals = (sent) =>
  enqueue(async () => {
    const removals = await getPendingRemovals();
    for (const [key, values] of Object.entries(sent)) {
      if (!removals[key]) continue;
      const remaining = removals[key].filter((value) => !values.includes(value));
      if (remaining.length) removals[key] = remaining;
      else delete removals[key];
    }
    await setPendingRemovals(removals);
  });

async function postStorageToDevServer() {
  const storage = await chrome.storage.local.get();
  const values = Object.fromEntries(
    Object.entries(storage).filter(([key]) => isBlockedValuesKey(key))
  );
  const removed = await enqueue(getPendingRemovals);

  const response = await fetch(DEV_SERVER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values, removed }),
  });

  if (!response.ok) {
    throw new Error(`Server responded with ${response.status}`);
  }
  // An outdated server (pre-10.0 keys) ignores these keys: keep the pending
  // unblocks until a current server takes them.
  const result = await response.json();
  if (result.schema !== SERVER_SCHEMA) {
    throw new Error("Sync server is outdated; run `npm run sync:install`");
  }

  await clearSentRemovals(removed);
  console.log("[Dev Sync] Synced to local server");
}

const syncToDevServer = debounce(async () => {
  try {
    await postStorageToDevServer();
  } catch (error) {
    // Server not running - fetch rejects with a TypeError; retried on next change or startup
    if (error instanceof TypeError) return;
    console.debug("[Dev Sync] Error:", error.message);
  }
}, 1000);

const trackDevSyncChanges = async (changes) => {
  if (!Object.keys(changes).some(isBlockedValuesKey)) return;
  try {
    await recordRemovals(changes);
  } catch (error) {
    console.debug("[Dev Sync] Could not record unblocks:", error.message);
  }
  syncToDevServer();
};

export { syncToDevServer, trackDevSyncChanges };
