// Test helpers. No dependencies and no browser: import what you need from here.
//
//   import { loadContent, loadRuntime, fakeChrome, settle } from "./helpers/index.js";
//
// CONTENT SCRIPTS (classic scripts; they share one vm context, like in Chrome)
//   const { jobText } = loadContent(["modules/job-text.js"], ["jobText"]);
//   - List the files a script depends on first, in install.js order.
//     contentScripts() returns that whole list.
//   - Third argument: { chrome, globals }. globals adds or replaces page globals
//     such as document or location. There is no DOM: pass small fakes.
//   - fakeListing(text, { "css-class": "text" }) is a job card for the value
//     getters. It matches selectors by substring, so it does NOT prove that a
//     selector works on LinkedIn.
//   - Objects made in the vm have other prototypes, which deepEqual rejects:
//     wrap them, assert.deepEqual(plain(jobText.findYears(text)), [...]).
//
// RUNTIME MODULES (popup, background)
//   const { initializeStorage } = await loadRuntime("modules/storage.js", {
//     chrome: fakeChrome({ local: { hideSymbols: true } }),
//   });
//   - Sets globalThis.chrome, and every call gets fresh copies of the module and
//     of all it imports, so module state never leaks between tests.
//   - Also replaces globalThis.fetch: it only serves extension files and
//     rejects everything else, so tests never reach the dev sync server.
//
// CHROME: fakeChrome(options), see fake-chrome.js for all options
//   - chrome.storage.local/sync/session enforce Chrome's quotas and send real
//     change events. dump() reads an area synchronously; failNext("message")
//     makes its next write reject.
//   - Another device's change: chrome.storage.sync.set({ ..., syncId: "other" }).
//   - Events have emit(...): chrome.runtime.onInstalled.emit({ reason: "install" }).
//   - chrome.calls lists the other calls: [{ api: "tabs.reload", args: [1] }].
//
// TIME
//   - await settle() lets promises and change events finish.
//   - For debounced code, enable mock timers BEFORE loading or changing anything:
//       t.mock.timers.enable({ apis: ["setTimeout"] });
//       await chrome.storage.local.set({ ... });
//       await settle();
//       t.mock.timers.tick(2000);
//       await settle();
import fs from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { EXTENSION_ORIGIN, fakeChrome } from "./fake-chrome.js";

const root = path.resolve(import.meta.dirname, "../..");
const extension = path.join(root, "extension/chrome");
const readExtensionFile = (file) =>
  fs.readFileSync(path.join(extension, file), "utf8");
const manifest = JSON.parse(readExtensionFile("manifest.json"));

const plain = (value) => JSON.parse(JSON.stringify(value));

// Taken now, so mock timers never replace it
const { setImmediate } = globalThis;
const settle = async () => {
  for (let i = 0; i < 5; i++)
    await new Promise((resolve) => setImmediate(resolve));
};

const contentScripts = () =>
  [
    ...readExtensionFile("runtime/modules/install.js").matchAll(
      /"\/content\/([^"]+\.js)"/g,
    ),
  ].map(([, file]) => file);

class NoObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

const loadContent = (files, names, { chrome = fakeChrome(), globals } = {}) => {
  const context = vm.createContext({
    console,
    URL,
    URLSearchParams,
    // Looked up on every call, so mock timers work here too
    setTimeout: (...args) => globalThis.setTimeout(...args),
    clearTimeout: (...args) => globalThis.clearTimeout(...args),
    setInterval: (...args) => globalThis.setInterval(...args),
    clearInterval: (...args) => globalThis.clearInterval(...args),
    addEventListener() {},
    removeEventListener() {},
    MutationObserver: NoObserver,
    ResizeObserver: NoObserver,
    chrome,
    ...globals,
  });
  context.window ??= context;
  for (const file of files) {
    const filename = path.join(extension, "content", file);
    vm.runInContext(fs.readFileSync(filename, "utf8"), context, { filename });
  }
  // const and class are not properties of the global object: ask for them
  return vm.runInContext(`({ ${names.join(", ")} })`, context);
};

const fakeListing = (text, parts = {}) => ({
  innerText: text,
  textContent: text,
  querySelector(selector) {
    const key = Object.keys(parts).find((part) => selector.includes(part));
    return key === undefined
      ? null
      : { innerText: parts[key], textContent: parts[key] };
  },
});

// A module imported by a "?test=n" module gets the same query, which makes the
// whole import graph new for every loadRuntime
const extensionUrl = pathToFileURL(`${extension}/`).href;
registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    const { parentURL } = context;
    if (!parentURL?.startsWith(extensionUrl)) return resolved;
    if (!resolved.url.startsWith(extensionUrl)) return resolved;
    return { ...resolved, url: resolved.url + new URL(parentURL).search };
  },
});

const fetchExtensionFile = async (url) => {
  if (!String(url).startsWith(`${EXTENSION_ORIGIN}/`))
    throw new TypeError(`fetch failed (tests are offline): ${url}`);
  return new Response(
    readExtensionFile(String(url).slice(EXTENSION_ORIGIN.length)),
  );
};

let loads = 0;
const loadRuntime = async (file, { chrome = fakeChrome() } = {}) => {
  globalThis.chrome = chrome;
  globalThis.fetch = fetchExtensionFile;
  const url = pathToFileURL(path.join(extension, "runtime", file)).href;
  return import(`${url}?test=${++loads}`);
};

export {
  contentScripts,
  extension,
  fakeChrome,
  fakeListing,
  loadContent,
  loadRuntime,
  manifest,
  plain,
  readExtensionFile,
  root,
  settle,
};
