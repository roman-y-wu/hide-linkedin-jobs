import assert from "node:assert/strict";
import test from "node:test";
import {
  extension,
  fakeChrome,
  loadRuntime,
  readExtensionFile,
} from "./helpers/index.js";
import fs from "node:fs";
import path from "node:path";

const loadBlockedValues = async (local) => {
  const chrome = fakeChrome({ local });
  const module = await loadRuntime("popup/job-board/blocked-values.js", {
    chrome,
  });
  return { ...module, local: chrome.storage.local };
};

test("blocking a value keeps what Undo needs", async () => {
  const lastCleared = { at: 1, values: { "linkedIn.keyword.blocked": ["a"] } };
  const { blockValue, local } = await loadBlockedValues({
    lastCleared,
    "linkedIn.company.blocked.backup": ["Acme"],
  });

  assert.equal(await blockValue("linkedIn", "keyword", "C++"), true);

  assert.deepEqual(local.dump(), {
    lastCleared,
    "linkedIn.company.blocked.backup": ["Acme"],
    "linkedIn.keyword.blocked": ["C++"],
  });
});

test("blocking a blocked value reports it and changes nothing", async () => {
  const stored = { "linkedIn.keyword.blocked": ['/part[\\s-]?"time"/i'] };
  const { blockValue, local } = await loadBlockedValues(stored);

  assert.equal(
    await blockValue("linkedIn", "keyword", '/part[\\s-]?"time"/i'),
    false,
  );
  assert.deepEqual(local.dump(), stored);
});

test("unblocking removes only that value of that type", async () => {
  const { unblockValue, local } = await loadBlockedValues({
    "linkedIn.keyword.blocked": ["Acme", "sales"],
    "linkedIn.company.blocked": ["Acme"],
  });

  await unblockValue("linkedIn", "keyword", "Acme");

  assert.deepEqual(local.dump(), {
    "linkedIn.keyword.blocked": ["sales"],
    "linkedIn.company.blocked": ["Acme"],
  });
});

test("unblocking a company removes its other spellings, a keyword only itself", async () => {
  const { unblockValue, local } = await loadBlockedValues({
    "linkedIn.company.blocked": ["ACME  Corp", "Acme Corp", "Acme"],
    "linkedIn.keyword.blocked": ["MD", "md"],
  });

  await unblockValue("linkedIn", "company", "Acme Corp");
  await unblockValue("linkedIn", "keyword", "MD");

  assert.deepEqual(local.dump(), {
    "linkedIn.company.blocked": ["Acme"],
    "linkedIn.keyword.blocked": ["md"],
  });
});

test("the count covers blocked values only", async () => {
  const { countBlocked } = await loadBlockedValues();
  assert.equal(
    countBlocked("linkedIn", {
      "linkedIn.keyword.blocked": ["a", "b"],
      "linkedIn.company.blocked": ["c"],
      "linkedIn.company.blocked.backup": ["d"],
      lastSynced: { "linkedIn.keyword.blocked": ["a"] },
      hideSymbols: true,
    }),
    3,
  );
});

test("Undo is offered for lastCleared and for an older backup", async () => {
  const { countUndoable } = await loadBlockedValues();
  const key = "linkedIn.company.blocked";
  const can = (storage) => countUndoable("linkedIn", storage);

  assert.equal(can({}), 0);
  assert.equal(can({ lastCleared: null, [`${key}.backup`]: [] }), 0);
  assert.equal(can({ lastCleared: { at: 1, values: { [key]: [] } } }), 0);
  assert.equal(
    can({ lastCleared: { at: 1, values: { [key]: ["a"] } }, [key]: ["b"] }),
    1,
  );
  assert.equal(can({ [`${key}.backup`]: ["a"], [key]: ["b"] }), 1);
});

test("the filter ignores case and outer spaces", async () => {
  const { matchesFilter } = await loadBlockedValues();
  assert.equal(matchesFilter("Acme Corp", " acme "), true);
  assert.equal(matchesFilter("C++", "c+"), true);
  assert.equal(matchesFilter("Acme Corp", "corp acme"), false);
  assert.equal(matchesFilter("Acme Corp", ""), true);
});

test("the popup explains a page it cannot read", async () => {
  const { getHealthMessage, getPageCountText } =
    await loadRuntime("popup/health.js");
  assert.equal(getHealthMessage("ok"), "");
  assert.equal(getHealthMessage(undefined), "");
  assert.match(getHealthMessage("listings"), /No job cards/);
  assert.match(getHealthMessage("company"), /Company names/);
  assert.equal(getPageCountText({ hasListings: false }), "");
  assert.equal(
    getPageCountText({ hasListings: true, blockedJobsCount: 7 }),
    "7 blocked on this page",
  );
});

test("everything the popup scripts look up exists in popup.html", () => {
  const html = readExtensionFile("runtime/popup/popup.html");
  const popup = path.join(extension, "runtime/popup");
  const scripts = fs
    .readdirSync(popup, { recursive: true })
    .filter((file) => file.endsWith(".js"))
    .map((file) => fs.readFileSync(path.join(popup, file), "utf8"))
    .join("\n");

  const names = [...scripts.matchAll(/\[name='([^']+)'\]/g)];
  const ids = [...scripts.matchAll(/querySelector\(\s*"#([\w-]+)/g)];
  assert.ok(names.length >= 10 && ids.length >= 8);
  for (const [, name] of names) assert.ok(html.includes(`name="${name}"`), name);
  for (const [, id] of ids) assert.ok(html.includes(`id="${id}"`), id);
});
