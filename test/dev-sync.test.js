import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime, settle } from "./helpers/index.js";

const COMPANY = "linkedIn.company.blocked";

// The few IndexedDB calls dev-sync.js uses, with one object store
const fakeIndexedDB = () => {
  const values = new Map();
  const request = (getResult) => {
    const result = {};
    setImmediate(() => {
      result.result = getResult();
      result.onsuccess();
    });
    return result;
  };
  const store = {
    get: (key) => request(() => structuredClone(values.get(key))),
    put: (value, key) => request(() => values.set(key, structuredClone(value))),
  };
  return {
    open: () =>
      request(() => ({
        transaction: () => ({ objectStore: () => store }),
        close() {},
      })),
  };
};

// Starts the service worker; a restart keeps local storage and IndexedDB
const start = async (t, { indexedDB, local, respond }) => {
  const chrome = fakeChrome({ local });
  const module = await loadRuntime("modules/dev-sync.js", { chrome });
  globalThis.indexedDB = indexedDB;
  t.after(() => delete globalThis.indexedDB);
  const posts = [];
  globalThis.fetch = async (url, { body }) => {
    posts.push(JSON.parse(body));
    return respond();
  };
  const wait = async () => {
    for (let i = 0; i < 5; i++) await settle();
  };
  const sync = async () => {
    module.syncToDevServer();
    t.mock.timers.tick(1000);
    await wait();
    return posts.at(-1);
  };
  return { ...module, sync };
};
const down = () => {
  throw new TypeError("fetch failed");
};
const up = () => Response.json({ schema: 2 });

test("an unblock made while the server is down survives a reload", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const indexedDB = fakeIndexedDB();
  const local = { [COMPANY]: ["a"] };
  const before = await start(t, { indexedDB, local, respond: down });
  await before.trackDevSyncChanges({
    [COMPANY]: { oldValue: ["Bombardier", "a"], newValue: ["a"] },
  });
  await before.sync();

  const after = await start(t, { indexedDB, local, respond: up });
  assert.deepEqual(await after.sync(), {
    values: local,
    removed: { [COMPANY]: ["Bombardier"] },
  });
  assert.deepEqual((await after.sync()).removed, {}, "sent only once");
});

test("deleted or damaged lists are not unblocks", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { sync, trackDevSyncChanges } = await start(t, {
    indexedDB: fakeIndexedDB(),
    respond: up,
  });
  await trackDevSyncChanges({ [COMPANY]: { oldValue: ["a"] } });
  await trackDevSyncChanges({ [COMPANY]: { oldValue: ["a"], newValue: true } });
  assert.deepEqual((await sync()).removed, {});
});
