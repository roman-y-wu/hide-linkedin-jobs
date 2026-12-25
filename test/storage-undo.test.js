import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime } from "./helpers/index.js";

const COMPANY = "linkedIn.company.blocked";
const KEYWORD = "linkedIn.keyword.blocked";

const load = async (local) => {
  const chrome = fakeChrome({ local });
  const module = await loadRuntime("modules/storage.js", { chrome });
  return { ...module, local: chrome.storage.local, sync: chrome.storage.sync };
};

test("undo merges what was cleared into what was blocked since", async () => {
  const { clearBlocked, undoClear, local } = await load({
    [COMPANY]: ["a", "b"],
    [KEYWORD]: ["intern"],
    [`${COMPANY}.backup`]: ["older"],
  });
  assert.equal(await clearBlocked("linkedIn"), 3);
  assert.deepEqual(local.dump()[COMPANY], []);
  assert.deepEqual(local.dump()[KEYWORD], []);
  assert.deepEqual(local.dump()[`${COMPANY}.backup`], []);
  assert.ok(local.dump().lastCleared.at > 0);

  // What the content script writes for a single block
  await local.set({ [COMPANY]: ["new"], [`${COMPANY}.backup`]: [] });
  assert.equal(await undoClear("linkedIn"), true);
  // Also what an earlier version had left to undo
  assert.deepEqual(local.dump()[COMPANY], ["a", "b", "new", "older"]);
  assert.deepEqual(local.dump()[KEYWORD], ["intern"]);
  assert.equal(local.dump().lastCleared, null);
  assert.equal(await undoClear("linkedIn"), false);
});

test("clearing again keeps what the first clear left to undo", async () => {
  const { clearBlocked, undoClear, local } = await load({
    [COMPANY]: ["a", "b"],
    [KEYWORD]: ["intern"],
  });
  await clearBlocked("linkedIn");
  await local.set({ [COMPANY]: ["b", "new"] });
  assert.equal(await clearBlocked("linkedIn"), 2);
  await undoClear("linkedIn");
  assert.deepEqual(local.dump()[COMPANY], ["a", "b", "new"]);
  assert.deepEqual(local.dump()[KEYWORD], ["intern"]);
});

test("clearing nothing keeps the last undo", async () => {
  const lastCleared = { at: 1, values: { [COMPANY]: ["a"] } };
  const { clearBlocked, local } = await load({ [COMPANY]: [], lastCleared });
  assert.equal(await clearBlocked("linkedIn"), 0);
  assert.deepEqual(local.dump().lastCleared, lastCleared);
});

test("a backup list from an earlier version can still be undone", async () => {
  const { undoClear, local } = await load({
    [COMPANY]: ["new"],
    [`${COMPANY}.backup`]: ["a"],
    lastCleared: null,
  });
  assert.equal(await undoClear("linkedIn"), true);
  assert.deepEqual(local.dump()[COMPANY], ["a", "new"]);
  assert.deepEqual(local.dump()[`${COMPANY}.backup`], []);
});

test("undo still works after an update", async () => {
  const { clearBlocked, initializeStorage, undoClear, local, sync } =
    await load({ [COMPANY]: ["a"] });
  await initializeStorage(local.dump());
  await clearBlocked("linkedIn");
  await initializeStorage(local.dump());
  assert.deepEqual(sync.dump()[COMPANY], []);
  await undoClear("linkedIn");
  assert.deepEqual(local.dump()[COMPANY], ["a"]);
});
