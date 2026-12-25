import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, settle } from "./helpers/index.js";

test("storage reports only real changes, with old and new values", async () => {
  const { storage } = fakeChrome({ local: { same: [1], changed: "a" } });
  const events = [];
  storage.local.onChanged.addListener((changes) => events.push(changes));

  await storage.local.set({ same: [1], changed: "b", added: true });
  await storage.local.remove(["added", "missing"]);
  await storage.local.set({ same: [1] });
  await settle();

  assert.deepEqual(events, [
    { added: { newValue: true }, changed: { oldValue: "a", newValue: "b" } },
    { added: { oldValue: true } },
  ]);
});

test("storage.get takes a key, a list or defaults", async () => {
  const { local } = fakeChrome({ local: { a: 1, b: 2 } }).storage;
  assert.deepEqual(await local.get(), { a: 1, b: 2 });
  assert.deepEqual(await local.get("a"), { a: 1 });
  assert.deepEqual(await local.get(["b", "c"]), { b: 2 });
  assert.deepEqual(await local.get({ a: 0, c: 3 }), { a: 1, c: 3 });
});

test("sync rejects a write over quota and keeps what it had", async () => {
  const { sync } = fakeChrome({ sync: { kept: true } }).storage;
  // The key and the quotes around the value count too
  await sync.set({ key: "x".repeat(8192 - 5) });
  await assert.rejects(
    sync.set({ key: "x".repeat(8192 - 4), other: 1 }),
    /QUOTA_BYTES_PER_ITEM/,
  );
  assert.deepEqual(Object.keys(sync.dump()), ["kept", "key"].sort());

  const large = Object.fromEntries(
    Array.from({ length: 13 }, (_, i) => [`item${i}`, "x".repeat(8000)]),
  );
  await assert.rejects(sync.set(large), /QUOTA_BYTES quota/);
});

test("sync limits writes per minute", async () => {
  const { sync } = fakeChrome().storage;
  for (let i = 0; i < 120; i++) await sync.set({ i });
  await assert.rejects(sync.set({ i: 0 }), /MAX_WRITE_OPERATIONS_PER_MINUTE/);
});
