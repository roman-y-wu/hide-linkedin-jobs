import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime, readExtensionFile } from "./helpers/index.js";

const popupSettings = readExtensionFile(
  "runtime/popup/settings/display-settings.js",
);
const matches = (text, pattern) =>
  [...text.matchAll(pattern)].map(([, match]) => match);

test("every setting is registered, so an update keeps it", async () => {
  const keys = new Set(
    [popupSettings, readExtensionFile("content/modules/job-listings.js")].flatMap(
      (text) => matches(text, /storageKey:\s*["']([^"']+)["']/g),
    ),
  );
  // The pattern still finds them
  assert.ok(keys.size >= 6, `found only ${[...keys]}`);
  keys.add("hideAppliedJobs").add("hideViewedJobs");

  const chrome = fakeChrome();
  const { initializeStorage } = await loadRuntime("modules/storage.js", {
    chrome,
  });
  await initializeStorage({});
  const defaults = chrome.storage.local.dump();
  assert.equal(defaults.hideAppliedJobs, false);
  assert.equal(defaults.hideViewedJobs, false);

  const changed = Object.fromEntries(
    [...keys].map((key) => [
      key,
      key === "blockButtonAttribute" ? "company" : !defaults[key],
    ]),
  );
  await initializeStorage(changed);
  for (const storage of [chrome.storage.local.dump(), chrome.storage.sync.dump()])
    for (const [key, value] of Object.entries(changed))
      assert.equal(storage[key], value, key);
});

test("every popup setting has its input in popup.html", () => {
  const html = readExtensionFile("runtime/popup/popup.html");
  const names = matches(popupSettings, /\[name=['"]([^'"]+)['"]\]/g);
  assert.ok(names.length >= 6, `found only ${names}`);
  for (const name of names) assert.ok(html.includes(`name="${name}"`), name);
});
