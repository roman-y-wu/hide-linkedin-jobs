// Each test here is a way blocked values were lost or stopped syncing
import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime, settle } from "./helpers/index.js";

const COMPANY = "linkedIn.company.blocked";
const JOB = "linkedIn.job.blocked";
const names = (count, prefix = "Company") =>
  Array.from(
    { length: count },
    (_, i) => `${prefix} ${String(i).padStart(4, "0")}`,
  );

// The service worker of an initialized extension. start: false leaves out
// initializing, for storage in the state an earlier session left it in.
const startWorker = async (t, { local = {}, sync = {}, start = true } = {}) => {
  t.mock.timers.reset();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome({ local, sync });
  const worker = await loadRuntime("modules/storage.js", { chrome });
  if (start) await worker.initializeStorage(local);
  await settle();
  chrome.storage.local.onChanged.addListener(worker.syncSyncStorage);
  chrome.storage.sync.onChanged.addListener(worker.syncLocalStorage);
  const area = chrome.storage;
  return {
    ...area,
    chrome,
    worker,
    pushed: async () => {
      await settle();
      t.mock.timers.tick(2000);
      await settle();
    },
    localList: (key = COMPANY) => area.local.dump()[key],
    syncList: (key = COMPANY) => worker.deChunkStorage(area.sync.dump())[key],
  };
};

test("restoring a long list survives a late cleanup by the worker", async (t) => {
  const { chrome, local, sync, worker, pushed, localList, syncList } =
    await startWorker(t, { local: { [COMPANY]: ["Old"] } });
  // The worker handles sync changes only once the popup is done
  sync.onChanged.removeListener(worker.syncLocalStorage);
  const late = [];
  const collect = (changes) => late.push(changes);
  sync.onChanged.addListener(collect);
  const popup = await loadRuntime("modules/storage.js", { chrome });
  const values = names(1000);
  await popup.initializeStorage({ [COMPANY]: values }, { replace: true });
  await settle();
  sync.onChanged.removeListener(collect);
  for (const changes of late) await worker.syncLocalStorage(changes);
  await pushed();
  assert.deepEqual(localList(), values);
  assert.deepEqual(syncList(), values);
  assert.deepEqual(local.dump().lastSynced?.[COMPANY], values);
});

test("restoring replaces the lists while the worker is listening", async (t) => {
  const { chrome, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["Old", "Both"] },
  });
  const popup = await loadRuntime("modules/storage.js", { chrome });
  await popup.initializeStorage(
    { [COMPANY]: ["Both", "New"] },
    { replace: true },
  );
  await pushed();
  assert.deepEqual(localList(), ["Both", "New"]);
  assert.deepEqual(syncList(), ["Both", "New"]);
});

test("another device's change keeps a block that was not pushed yet", async (t) => {
  const { local, sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["a", "removed"] },
  });
  await local.set({ [COMPANY]: ["a", "LOCAL"] });
  await settle();
  await sync.set({ [COMPANY]: ["REMOTE", "a", "removed"], syncId: "other" });
  await pushed();
  assert.deepEqual(localList(), ["LOCAL", "REMOTE", "a"]);
  assert.deepEqual(syncList(), ["LOCAL", "REMOTE", "a"]);
});

test("an unblock on another device is applied here", async (t) => {
  const { sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["a", "b"] },
  });
  await sync.set({ [COMPANY]: ["a"], syncId: "other" });
  await pushed();
  assert.deepEqual(localList(), ["a"]);
  assert.deepEqual(syncList(), ["a"]);
});

test("another device's setting keeps a block from before a restart", async (t) => {
  const { local, sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["LOCAL", "a"], lastSynced: { [COMPANY]: ["a"] } },
    sync: { [COMPANY]: ["a"] },
    start: false,
  });
  await sync.set({ hideSymbols: true, syncId: "other" });
  await pushed();
  assert.deepEqual(localList(), ["LOCAL", "a"]);
  assert.deepEqual(syncList(), ["LOCAL", "a"]);
  assert.equal(local.dump().hideSymbols, true);
});

test("without a last sync, both lists are joined", async (t) => {
  const { sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["LOCAL", "a"] },
    sync: { [COMPANY]: ["a"] },
    start: false,
  });
  await sync.set({ [COMPANY]: ["REMOTE", "a"], syncId: "other" });
  await pushed();
  assert.deepEqual(localList(), ["LOCAL", "REMOTE", "a"]);
  assert.deepEqual(syncList(), ["LOCAL", "REMOTE", "a"]);
});

test("an update keeps what another device synced", async (t) => {
  const { localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["LOCAL", "a"], lastSynced: { [COMPANY]: ["a", "b"] } },
    sync: { [COMPANY]: ["REMOTE", "a", "b"] },
  });
  assert.deepEqual(localList(), ["LOCAL", "REMOTE", "a"]);
  assert.deepEqual(syncList(), ["LOCAL", "REMOTE", "a"]);
});

test("a damaged local list is repaired from sync, not emptied there", async (t) => {
  const { localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: true, lastSynced: { [COMPANY]: ["a"] } },
    sync: { [COMPANY]: ["a"] },
  });
  assert.deepEqual(localList(), ["a"]);
  assert.deepEqual(syncList(), ["a"]);
});

test("a full sync storage never shrinks the local list", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome({
    local: { [COMPANY]: names(300), syncError: "QUOTA_BYTES quota exceeded" },
    sync: { [COMPANY]: names(100), [`${COMPANY}_1`]: names(200).slice(100) },
  });
  // The change wakes the worker, before its first read of storage is done
  const { get } = chrome.storage.local;
  chrome.storage.local.get = async (keys) => {
    await new Promise((resolve) => setImmediate(resolve));
    return get(keys);
  };
  const worker = await loadRuntime("modules/storage.js", { chrome });
  await worker.syncLocalStorage({ hideSymbols: { newValue: true } });
  await settle();
  assert.deepEqual(chrome.storage.local.dump()[COMPANY], names(300));
});

test("an update keeps what was synced while it started", async (t) => {
  const { local, worker, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["a"], lastSynced: { [COMPANY]: ["a"] } },
    sync: { [COMPANY]: ["REMOTE", "a"] },
    start: false,
  });
  const storage = local.dump();
  await worker.syncPendingChanges();
  await worker.initializeStorage(storage);
  assert.deepEqual(localList(), ["REMOTE", "a"]);
  assert.deepEqual(syncList(), ["REMOTE", "a"]);
});

test("a failed push does not lose another device's block", async (t) => {
  const { local, sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["a"] },
  });
  sync.failNext("This request exceeds the MAX_WRITE_OPERATIONS_PER_MINUTE quota.");
  await local.set({ [COMPANY]: ["L1", "a"] });
  await pushed();
  assert.ok(!local.dump().syncError, "only a full storage is reported");
  await sync.set({ [COMPANY]: ["REMOTE", "a"], syncId: "other" });
  await settle();
  await local.set({ [COMPANY]: [...localList(), "L2"] });
  await pushed();
  assert.deepEqual(localList().sort(), ["L1", "L2", "REMOTE", "a"]);
  assert.deepEqual(syncList(), ["L1", "L2", "REMOTE", "a"]);
});

test("a full sync storage is reported, and cleared once it fits", async (t) => {
  const { local, pushed, syncList } = await startWorker(t);
  await local.set({ [COMPANY]: names(4000, "A company with a long name") });
  await pushed();
  assert.match(local.dump().syncError, /QUOTA_BYTES/);
  assert.deepEqual(syncList(), []);
  await local.set({ [COMPANY]: ["a"] });
  await pushed();
  assert.equal(local.dump().syncError, "");
  assert.deepEqual(syncList(), ["a"]);
});

test("changes left from the last session are pushed at startup", async (t) => {
  const { worker, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["LOCAL", "a"], lastSynced: { [COMPANY]: ["a", "b"] } },
    sync: { [COMPANY]: ["a", "b"], hideSymbols: true },
    start: false,
  });
  await worker.syncPendingChanges();
  assert.deepEqual(syncList(), ["LOCAL", "a"]);
});

test("startup waits for data from before 10.0 to be migrated", async (t) => {
  const legacy = {
    "JobAttributeManager.linkedIn.companyName.blockedJobAttributeValues": ["L"],
  };
  const { local, worker, localList } = await startWorker(t, {
    local: legacy,
    sync: { [COMPANY]: ["REMOTE"] },
    start: false,
  });
  await worker.syncPendingChanges();
  await worker.initializeStorage(local.dump());
  assert.deepEqual(localList(), ["L", "REMOTE"]);
});

test("long values fit the item limit of sync storage", async (t) => {
  const { local, sync, pushed, syncList } = await startWorker(t);
  const jobs = names(100, `Société Générale: ${"é".repeat(60)}`);
  await local.set({ [JOB]: jobs });
  await pushed();
  assert.ok(!local.dump().syncError);
  assert.ok(Object.hasOwn(sync.dump(), `${JOB}_1`));
  assert.deepEqual(syncList(JOB), jobs);
});

test("a shortened list leaves no old values in sync", async (t) => {
  const { local, sync, pushed, syncList } = await startWorker(t, {
    local: { [COMPANY]: names(1000) },
  });
  assert.ok(Object.hasOwn(sync.dump(), `${COMPANY}_1`));
  await local.set({ [COMPANY]: ["a"] });
  await pushed();
  assert.deepEqual(syncList(), ["a"]);
  assert.ok(!Object.hasOwn(sync.dump(), `${COMPANY}_1`));
});

test("a failed push of a shortened list leaves sync complete", async (t) => {
  const { local, sync, pushed, syncList } = await startWorker(t, {
    local: { [COMPANY]: names(1000) },
  });
  const { set } = sync;
  sync.set = async () => {
    throw new Error("QUOTA_BYTES quota exceeded");
  };
  await local.set({ [COMPANY]: names(500) });
  await pushed();
  sync.set = set;
  assert.deepEqual(syncList(), names(1000));
});

test("backup lists stay on their device, and leave sync once undone", async (t) => {
  const backup = `${COMPANY}.backup`;
  const { local, sync, pushed, worker, syncList } = await startWorker(t, {
    local: { [COMPANY]: [], [backup]: ["b1", "b2"] },
    sync: { [backup]: ["b1", "b2"] },
  });
  await sync.set({ [backup]: [], syncId: "other" });
  await pushed();
  assert.deepEqual(local.dump()[backup], ["b1", "b2"]);
  await sync.set({ [backup]: ["b1", "b2"], syncId: "another" });
  await pushed();
  assert.equal(await worker.undoClear("linkedIn"), true);
  await pushed();
  assert.deepEqual(syncList(), ["b1", "b2"]);
  assert.deepEqual(sync.dump()[backup], []);
});

test("a list that is incomplete in sync is filled again", async (t) => {
  const { local, sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: names(1000) },
  });
  // An older version removes a chunk, and then its write fails
  await sync.remove(`${COMPANY}_1`);
  await pushed();
  await local.set({ [JOB]: ["new"] });
  await pushed();
  assert.deepEqual(localList(), names(1000));
  assert.deepEqual(syncList(), names(1000));
});

test("a device that finds an incomplete list keeps its own values", async (t) => {
  const first = await startWorker(t, { local: { [COMPANY]: names(1000) } });
  const state = { local: first.local.dump(), sync: first.sync.dump() };
  await first.local.set({ [JOB]: ["j"] });
  await first.pushed();
  const second = await startWorker(t, { ...state, start: false });
  const { [`${COMPANY}_1`]: gone, ...partial } = first.sync.dump();
  assert.ok(gone.length);
  await second.sync.remove(`${COMPANY}_1`);
  await second.sync.set(partial);
  await second.pushed();
  assert.deepEqual(second.localList(), names(1000));
  assert.deepEqual(second.syncList(), names(1000));
  assert.deepEqual(second.localList(JOB), ["j"]);
});

// Two devices, each with its own storage. deliver() is what Chrome does between
// them: the receiver gets what sync storage holds on the sender.
const startDevices = async (t, local) => {
  const devices = [
    await startWorker(t, { local }),
    await startWorker(t, { local }),
  ];
  const on = async (device, task) => {
    globalThis.chrome = device.chrome;
    const result = await task(device);
    await device.pushed();
    return result;
  };
  const deliver = (from, to) => {
    const items = from.sync.dump();
    return on(to, ({ sync }) => sync.set(items));
  };
  const [a, b] = devices;
  await deliver(a, b);
  await deliver(b, a);
  return { a, b, on, deliver };
};

test("two devices that block at the same time both keep their block", async (t) => {
  const { a, b, on, deliver } = await startDevices(t, { [COMPANY]: ["a"] });
  await on(a, ({ local }) => local.set({ [COMPANY]: ["a", "FROM_A"] }));
  await on(b, ({ local }) => local.set({ [COMPANY]: ["a", "FROM_B"] }));
  // B's write wins
  await deliver(b, a);
  await deliver(a, b);
  for (const device of [a, b])
    assert.deepEqual(device.localList(), ["FROM_A", "FROM_B", "a"]);
});

// Chrome syncs each key on its own: the lists can be from different writes
test("a list from another device's write is not taken for an unblock", async (t) => {
  const KEYWORD = "linkedIn.keyword.blocked";
  const { a, b, on, deliver } = await startDevices(t, {
    [COMPANY]: ["a"],
    [KEYWORD]: ["k"],
  });
  await on(a, ({ local }) => local.set({ [COMPANY]: ["a", "FROM_A"] }));
  await on(b, ({ local }) => local.set({ [COMPANY]: ["a", "FROM_B"] }));
  await on(a, ({ local }) => local.set({ [KEYWORD]: ["k", "k2"] }));
  // A's last write only had keywords, so B's companies stay next to its syncId
  const mixed = { ...a.sync.dump(), [COMPANY]: b.sync.dump()[COMPANY] };
  await on(b, ({ sync }) => sync.set(mixed));
  await on(b, ({ local, localList }) =>
    local.set({ [COMPANY]: [...localList(), "LATER"] }),
  );
  await deliver(b, a);
  await deliver(a, b);
  for (const device of [a, b]) {
    assert.deepEqual(device.localList(), ["FROM_A", "FROM_B", "LATER", "a"]);
    assert.deepEqual(device.localList(KEYWORD), ["k", "k2"]);
  }
});

test("a device that missed several writes still follows an unblock", async (t) => {
  const { a, b, on, deliver } = await startDevices(t, { [COMPANY]: ["a", "b"] });
  for (const list of [["a", "b", "c"], ["a", "c"], ["a", "c", "d"]])
    await on(b, ({ local }) => local.set({ [COMPANY]: list }));
  await on(a, ({ local }) => local.set({ [COMPANY]: ["a", "b", "A"] }));
  await deliver(b, a);
  assert.deepEqual(a.localList(), ["A", "a", "b", "c", "d"], "written at once");
  await deliver(a, b);
  for (const list of [["a", "b"], ["b"]])
    await on(b, ({ local }) => local.set({ [COMPANY]: list }));
  await deliver(b, a);
  assert.deepEqual(a.localList(), ["b"]);
});

test("an update keeps unblocks that a full sync storage missed", async (t) => {
  const { worker, local, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["C1", "C2"], syncError: "QUOTA_BYTES quota exceeded" },
    sync: { [COMPANY]: ["C0", "C1", "C2"], syncId: "old" },
    start: false,
  });
  // The service worker starts before the update is handled
  await worker.syncPendingChanges();
  await worker.initializeStorage(local.dump());
  assert.deepEqual(localList(), ["C1", "C2"]);
  assert.deepEqual(syncList(), ["C1", "C2"]);
});

test("a block during a merge is not lost", async (t) => {
  const { chrome, sync, pushed, worker, localList, syncList } =
    await startWorker(t, { local: { [COMPANY]: ["a"] } });
  const { get } = chrome.storage.local;
  chrome.storage.local.get = async (keys) => {
    const result = await get(keys);
    await new Promise((resolve) => setImmediate(resolve));
    return result;
  };
  await sync.set({ [COMPANY]: ["REMOTE", "a"], syncId: "other" });
  const changes = [
    worker.changeBlocked(COMPANY, { add: ["B"] }),
    worker.changeBlocked(COMPANY, { add: ["C"], remove: ["a"] }),
  ];
  await settle();
  await settle();
  assert.deepEqual(await Promise.all(changes), [true, true]);
  await pushed();
  await settle();
  assert.deepEqual(localList(), ["B", "C", "REMOTE"]);
  assert.deepEqual(syncList(), ["B", "C", "REMOTE"]);
  await assert.rejects(worker.changeBlocked("lastSynced", { add: ["x"] }));
});

test("an ignored change does not cancel the push of a block", async (t) => {
  const { local, pushed, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["a"], syncError: "an error" },
  });
  await local.set({ syncError: "an error" });
  await pushed();
  await local.set({ [COMPANY]: ["a", "b"] });
  await settle();
  t.mock.timers.tick(300);
  await local.set({ syncError: "" });
  await pushed();
  assert.deepEqual(syncList(), ["a", "b"]);
});

test("a sync failure does not stop initializing", async (t) => {
  const { local, chrome, worker } = await startWorker(t, { start: false });
  for (const method of ["get", "set", "remove"]) {
    const original = chrome.storage.sync[method];
    chrome.storage.sync[method] = async () => {
      throw new Error("QUOTA_BYTES quota exceeded");
    };
    await worker.initializeStorage({ [COMPANY]: [method], unknown: 1 });
    assert.ok(local.dump()[COMPANY].includes(method));
    chrome.storage.sync[method] = original;
  }
});

test("an older device's cleanup keeps newer settings and long lists", async (t) => {
  const { local, sync, pushed, localList } = await startWorker(t, {
    local: { [COMPANY]: names(300), hideAppliedJobs: true },
  });
  await local.set({ unknown: 1 });
  await sync.set({ cleanStorage: [COMPANY], syncId: "other" });
  await pushed();
  assert.equal(local.dump().hideAppliedJobs, true);
  assert.ok(!Object.hasOwn(local.dump(), "unknown"));
  assert.ok(Object.hasOwn(local.dump(), "lastSynced"));
  assert.deepEqual(localList(), names(300));
});

test("an update's cleanup command lists the chunks for older devices", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome();
  const commands = [];
  chrome.storage.sync.onChanged.addListener(({ cleanStorage }) => {
    if (cleanStorage?.newValue) commands.push(cleanStorage.newValue);
  });
  const { initializeStorage } = await loadRuntime("modules/storage.js", {
    chrome,
  });
  await initializeStorage({ [COMPANY]: names(1000) });
  await settle();
  assert.ok(commands[0].includes(`${COMPANY}_1`));
});

test("cleared sync storage is filled again", async (t) => {
  const { sync, pushed, localList, syncList } = await startWorker(t, {
    local: { [COMPANY]: ["a"], hideSymbols: true },
  });
  await sync.clear();
  await pushed();
  assert.deepEqual(localList(), ["a"]);
  assert.deepEqual(syncList(), ["a"]);
  assert.equal(sync.dump().hideSymbols, true);
});

test("local-only keys never reach sync, nor cause a write", async (t) => {
  const { local, sync, pushed, worker } = await startWorker(t, {
    local: { [COMPANY]: ["a"] },
  });
  await pushed();
  const before = sync.dump();
  await local.set({ lastCleared: { at: 1, values: { [COMPANY]: ["b"] } } });
  await local.set({ lastSynced: { [COMPANY]: ["a"] } });
  await pushed();
  assert.deepEqual(sync.dump(), before);
  await local.set({ [COMPANY]: ["a", "c"] });
  await pushed();
  assert.deepEqual(worker.LOCAL_ONLY_KEYS, ["lastCleared", "lastSynced"]);
  for (const key of worker.LOCAL_ONLY_KEYS)
    assert.ok(!Object.hasOwn(sync.dump(), key));
});
