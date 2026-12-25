// Runs the whole popup against popup.html in a small fake DOM
import assert from "node:assert/strict";
import test from "node:test";
import {
  fakeChrome,
  loadRuntime,
  readExtensionFile,
  settle,
} from "./helpers/index.js";
import { FakeElement, createPage, h, page } from "./helpers/fake-dom.js";

const COMPANY = "linkedIn.company.blocked";
const KEYWORD = "linkedIn.keyword.blocked";
const JOBS = "https://www.linkedin.com/jobs/search/";

const openPopup = async (t, { local = {}, status, onTabMessage } = {}) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  createPage();
  const body = page.html.querySelector("body");
  body.innerHTML = /<body>([^]*)<\/body>/.exec(
    readExtensionFile("runtime/popup/popup.html"),
  )[1];
  FakeElement.prototype.animate = () => ({ finished: Promise.resolve() });
  FakeElement.prototype.scrollIntoView = () => {};
  globalThis.document = {
    documentElement: page.html,
    body,
    createElement: (tag) => {
      const element = h(tag);
      if (tag === "template") element.content = element;
      return element;
    },
    createElementNS: (namespace, tag) => h(tag),
    querySelector: (selector) => page.html.querySelector(selector),
    querySelectorAll: (selector) => page.html.querySelectorAll(selector),
    addEventListener() {},
  };
  globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
  globalThis.addEventListener = () => {};
  for (const input of body.querySelectorAll("input")) input.value = "";
  const tabStatus = {
    jobBoard: { id: "linkedIn" },
    hasListings: true,
    blockedJobsCount: 0,
    health: "ok",
    ...status,
  };
  const chrome = fakeChrome({
    local: { blockButtonAttribute: "", ...local },
    tabs: [{ id: 1, url: JOBS, active: true }],
    onTabMessage: onTabMessage ?? (() => tabStatus),
  });
  await loadRuntime("popup/popup.js", { chrome });
  await settle();
  const find = (selector) => page.html.querySelector(selector);
  return {
    find,
    tabStatus,
    chrome,
    stored: (key) => chrome.storage.local.dump()[key],
    click: async (element) => {
      element.click();
      await settle();
    },
    type: async (selector, value) => {
      find(selector).value = value;
      find(selector).dispatchEvent({ type: "keydown", key: "Enter" });
      await settle();
    },
  };
};

test("Unhide all needs two clicks, and Undo brings everything back", async (t) => {
  const { find, click, stored } = await openPopup(t, {
    local: { [COMPANY]: ["Acme", "Beta"], [KEYWORD]: ["intern"] },
  });
  const unhide = find("#unhide-all-jobs");
  const undo = find("#undo-unhide-all-jobs");
  assert.equal(undo.disabled, true);
  await click(unhide);
  assert.deepEqual(stored(COMPANY), ["Acme", "Beta"]);
  await click(unhide);
  assert.deepEqual([stored(COMPANY), stored(KEYWORD)], [[], []]);
  assert.match(undo.textContent, /\(3\)$/);
  await click(undo);
  assert.deepEqual(stored(COMPANY), ["Acme", "Beta"]);
  assert.deepEqual(stored(KEYWORD), ["intern"]);
  assert.equal(undo.disabled, true);
});

test("a button in the list unblocks its value", async (t) => {
  const { find, click, stored } = await openPopup(t, {
    local: { [COMPANY]: ["Acme", "Beta"] },
  });
  await click(find("[data-job-attribute-value='Acme']"));
  assert.deepEqual(stored(COMPANY), ["Beta"]);
  assert.equal(find("[data-job-attribute-value='Acme']"), null);
});

test("a keyword is blocked with Enter, unless it cannot work", async (t) => {
  const { find, type, stored } = await openPopup(t);
  await type("[name='add-keyword']", "/(/");
  assert.equal(stored(KEYWORD), undefined);
  assert.match(find("#keyword-hint").textContent, /does not work/);
  await type("[name='add-keyword']", " C++ ");
  assert.deepEqual(stored(KEYWORD), ["C++"]);
});

test("every checkbox in Settings writes its own key", async (t) => {
  const { find, stored } = await openPopup(t);
  for (const [name, key] of Object.entries({
    "remove-hidden-jobs": "removeHiddenJobs",
    "remove-block-buttons": "removeBlockButtons",
    "hide-symbols": "hideSymbols",
    "hide-french-only-jobs": "hideFrenchOnlyJobs",
    "hide-applied-jobs": "hideAppliedJobs",
    "hide-viewed-jobs": "hideViewedJobs",
    "highlight-experience": "highlightExperience",
  })) {
    assert.equal(stored(key), undefined, key);
    const checkbox = find(`[name='${name}']`);
    checkbox.checked = true;
    checkbox.dispatchEvent({ type: "input" });
    await settle();
    assert.equal(stored(key), true, key);
  }
});

test("the page's health is shown while something is wrong", async (t) => {
  const { find, chrome, tabStatus } = await openPopup(t, {
    status: { health: "company", blockedJobsCount: 2 },
  });
  const health = find("#page-health");
  assert.equal(health.hidden, false);
  assert.match(health.textContent, /Company names/);
  assert.match(find(".page-count").textContent, /^2 blocked/);
  chrome.runtime.onMessage.emit(
    { request: "refresh popup", data: { ...tabStatus, health: "ok" } },
    { tab: { id: 1 } },
    () => {},
  );
  await settle();
  assert.equal(health.hidden, true);
  assert.equal(health.textContent, "");
});

test("a frozen page does not keep the blocked list out of reach", async (t) => {
  const { find, click } = await openPopup(t, {
    local: { [KEYWORD]: ["slow"] },
    onTabMessage: () => new Promise(() => {}),
  });
  const search = () => page.html.getAttribute("data-job-board-id");
  assert.equal(search(), null);
  t.mock.timers.tick(1000);
  await settle();
  await click(find(".options-container-job-search .manage-blocked-button"));
  assert.ok(find("[data-job-attribute-value='slow']"));
});
