import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime, settle } from "./helpers/index.js";

const COMPANY = "linkedIn.company.blocked";

const load = async (t, storage) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome({ local: storage });
  const module = await loadRuntime("modules/storage.js", { chrome });
  chrome.storage.local.onChanged.addListener(module.syncSyncStorage);
  chrome.storage.sync.onChanged.addListener(module.syncLocalStorage);
  await module.initializeStorage(storage);
  await settle();
  return { ...module, ...chrome.storage };
};

test("initializing keeps user data and drops unknown keys", async (t) => {
  const { local } = await load(t, {
    [COMPANY]: ["Acme"],
    highlightExperience: false,
    unknown: 1,
  });
  assert.deepEqual(local.dump()[COMPANY], ["Acme"]);
  assert.equal(local.dump().highlightExperience, false);
  assert.ok(!Object.hasOwn(local.dump(), "unknown"));
});

test("a local change reaches sync after the debounce", async (t) => {
  const { deChunkStorage, local, sync } = await load(t, { [COMPANY]: ["Acme"] });
  const values = Array.from({ length: 250 }, (_, i) => `Company ${i}`).sort();
  await local.set({ [COMPANY]: values });
  await settle();
  assert.deepEqual(sync.dump()[COMPANY], ["Acme"]);
  t.mock.timers.tick(2000);
  await settle();
  assert.deepEqual(deChunkStorage(sync.dump())[COMPANY], values);
});

test("a change from another device reaches local storage", async (t) => {
  const { local, sync } = await load(t, { [COMPANY]: ["Acme"] });
  await sync.set({ [COMPANY]: ["Acme", "Beta"], syncId: "other" });
  await settle();
  assert.deepEqual(local.dump()[COMPANY], ["Acme", "Beta"]);
});

test("damaged values are replaced by their defaults", async (t) => {
  const { local } = await load(t, {
    [COMPANY]: true,
    "linkedIn.job.blocked": "Acme",
    "linkedIn.keyword.blocked": ["intern", 5, "", null, "intern"],
    "linkedIn.keyword.blocked.backup": { 0: "a" },
    hideSymbols: "yes",
    highlightExperience: 0,
    blockButtonAttribute: "constructor",
    recentSearchQueryJobBoardId: "indeed",
  });
  const storage = local.dump();
  assert.deepEqual(storage[COMPANY], []);
  assert.deepEqual(storage["linkedIn.job.blocked"], []);
  assert.deepEqual(storage["linkedIn.keyword.blocked"], ["intern"]);
  assert.deepEqual(storage["linkedIn.keyword.blocked.backup"], []);
  assert.equal(storage.hideSymbols, false);
  assert.equal(storage.highlightExperience, true);
  assert.equal(storage.blockButtonAttribute, "");
  assert.equal(storage.recentSearchQueryJobBoardId, "linkedIn");
});

test("data from before 10.0 is migrated", async (t) => {
  const { local, sync } = await load(t, {
    "JobAttributeManager.linkedIn.companyName.blockedJobAttributeValues": [
      "Acme",
    ],
    "JobDisplayManager.linkedIn.hideSymbols": true,
  });
  for (const storage of [local.dump(), sync.dump()]) {
    assert.deepEqual(storage[COMPANY], ["Acme"]);
    assert.equal(storage.hideSymbols, true);
    assert.equal(storage.blockButtonAttribute, "company");
    assert.ok(!Object.keys(storage).some((key) => key.startsWith("Job")));
  }
});

const LEGACY =
  "JobAttributeManager.linkedIn.companyName.blockedJobAttributeValues";

test("migrating joins the old, new and synced lists", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome({
    local: { [LEGACY]: ["old", "both"], [COMPANY]: ["both", "new"] },
    sync: { [LEGACY]: ["old", "REMOTE"] },
  });
  const { initializeStorage } = await loadRuntime("modules/storage.js", {
    chrome,
  });
  await initializeStorage(chrome.storage.local.dump());
  for (const area of [chrome.storage.local, chrome.storage.sync]) {
    assert.deepEqual(area.dump()[COMPANY], ["REMOTE", "both", "new", "old"]);
    assert.ok(!Object.hasOwn(area.dump(), LEGACY));
  }
});

test("a migration that is interrupted can start again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome({
    local: { [LEGACY]: ["x"] },
    sync: { [LEGACY]: ["x"] },
  });
  const { initializeStorage } = await loadRuntime("modules/storage.js", {
    chrome,
  });
  const { local, sync } = chrome.storage;
  local.failNext("stopped");
  await assert.rejects(initializeStorage(local.dump()));
  assert.deepEqual(local.dump(), { [LEGACY]: ["x"] });
  assert.deepEqual(sync.dump(), { [LEGACY]: ["x"] });
  await initializeStorage(local.dump());
  assert.deepEqual(local.dump()[COMPANY], ["x"]);
});
