import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  contentScripts,
  extension,
  fakeChrome,
  loadContent,
  loadRuntime,
  settle,
} from "./helpers/index.js";

test("installing registers content scripts that exist", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome();
  await loadRuntime("background/background.js", { chrome });
  chrome.runtime.onInstalled.emit({ reason: "install" });
  await settle();

  const [script] = await chrome.scripting.getRegisteredContentScripts();
  assert.deepEqual(
    script.js,
    contentScripts().map((file) => `/content/${file}`),
  );
  for (const file of [...script.js, ...script.css])
    assert.ok(fs.existsSync(path.join(extension, file)), file);
  // New installs start from data/blocked-values.json
  const { local } = chrome.storage;
  assert.ok(local.dump()["linkedIn.company.blocked"].length);
  assert.equal(local.dump().syncError, "");
});

test("content scripts load in the registered order", () => {
  const template = { content: {} };
  const files = contentScripts();
  assert.equal(files.at(-1), "content.js");
  // content.js starts working when it loads, which needs a real page
  const loaded = loadContent(
    files.slice(0, -1),
    ["keywordPattern", "isFrenchOnlyTitle", "jobText", "jobDescription"],
    { globals: { document: { createElement: () => template } } },
  );
  assert.equal(loaded.isFrenchOnlyTitle("Data Analyst"), false);
  assert.equal(typeof loaded.jobDescription.start, "function");
});
