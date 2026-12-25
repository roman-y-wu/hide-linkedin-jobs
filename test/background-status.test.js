import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadContent, loadRuntime } from "./helpers/index.js";

const { getJobBoardById } = await loadRuntime("modules/job-boards.js");
const jobBoard = getJobBoardById("linkedIn");

// Elements are described by what the health check asks about them: there is no
// DOM here, so this does not prove that a selector works on LinkedIn
const element = ({ text = "Some job", company = "", covered = false } = {}) => ({
  children: [{ matches: () => false, textContent: text }],
  matches: () => false,
  closest: () => (covered ? {} : null),
  querySelector: () => (company ? { textContent: company } : null),
});

const startStatus = (t, { path = "/jobs/search/" } = {}) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const chrome = fakeChrome();
  const page = { cards: [], markers: [], iframe: false };
  const session = new Map();
  const location = {
    pathname: path,
    reloads: 0,
    reload: () => location.reloads++,
  };
  const { hnsStatus } = loadContent(
    ["modules/status.js"],
    ["hnsStatus"],
    {
      chrome,
      globals: {
        Date: { now: () => Date.now() },
        location,
        sessionStorage: {
          getItem: (key) => session.get(key) ?? null,
          setItem: (key, value) => session.set(key, value),
          removeItem: (key) => session.delete(key),
        },
        document: {
          hidden: false,
          querySelector: (selector) =>
            selector.startsWith("iframe") && page.iframe ? {} : null,
          querySelectorAll: (selector) => {
            if (selector === "[data-hns-job-listing]") return page.cards;
            return selector.includes("data-occludable-job-id")
              ? page.markers
              : [];
          },
        },
      },
    },
  );
  const status = hnsStatus(jobBoard);
  const query = () => {
    let reply;
    status.getTabStatus({ sendResponse: (value) => (reply = value) });
    return reply;
  };
  const sent = () =>
    chrome.calls.filter(({ api }) => api === "runtime.sendMessage");
  return { chrome, location, page, query, sent, status };
};

const list = (length, options) => Array.from({ length }, () => element(options));

test("health reports unrecognized job cards after two checks", (t) => {
  const { page, query, sent, location } = startStatus(t);
  page.markers = list(5);
  t.mock.timers.tick(3000);
  assert.equal(query().health, "ok");
  t.mock.timers.tick(3000);
  assert.equal(query().health, "listings");
  t.mock.timers.tick(150);
  assert.equal(sent().length, 1);
  assert.equal(sent()[0].args[0].data.health, "listings");

  location.pathname = "/feed/";
  assert.equal(query().health, "ok");
  location.pathname = "/jobs/search/";
  page.markers = [];
  t.mock.timers.tick(3000);
  assert.equal(query().health, "ok");
});

test("health ignores empty, covered and few markers", (t) => {
  const { page, query } = startStatus(t);
  page.markers = [
    ...list(20, { text: " " }),
    ...list(20, { covered: true }),
    ...list(2),
  ];
  t.mock.timers.tick(9000);
  assert.equal(query().health, "ok");
});

test("health reports missing companies when most cards lack one", (t) => {
  const { page, query } = startStatus(t);
  page.cards = [...list(3), ...list(4, { company: "Acme" })];
  t.mock.timers.tick(6000);
  assert.equal(query().health, "ok");
  page.cards = [...list(4), ...list(3, { company: "Acme" })];
  t.mock.timers.tick(6000);
  assert.equal(query().health, "company");
});

test("a collection iframe that survives a reload does not cause another", (t) => {
  const { page, query, location } = startStatus(t, {
    path: "/jobs/collections/recommended/",
  });
  page.iframe = true;
  query();
  // The reloaded page is still loading, then shows the iframe again
  page.iframe = false;
  query();
  page.iframe = true;
  query();
  t.mock.timers.tick(60_000);
  query();
  assert.equal(location.reloads, 1);
  assert.equal(query().health, "listings");

  // Left the collection, and came back in the same tab
  page.iframe = false;
  query();
  page.iframe = true;
  query();
  assert.equal(location.reloads, 2);
});

test("a burst of listings sends one status, and an orphaned script none", (t) => {
  const { chrome, sent, status } = startStatus(t);
  for (let i = 0; i < 25; i++) status.sendTabStatus();
  t.mock.timers.tick(150);
  assert.equal(sent().length, 1);

  delete chrome.runtime.id;
  chrome.runtime.sendMessage = () => {
    throw new Error("Extension context invalidated.");
  };
  status.sendTabStatus();
  assert.doesNotThrow(() => t.mock.timers.tick(10_000));
});

test("content messages keep the channel open only for late replies", () => {
  const chrome = fakeChrome();
  const { messaging } = loadContent(["modules/messaging.js"], ["messaging"], {
    chrome,
  });
  messaging.addMessageListener("now", ({ sendResponse }) => sendResponse(1));
  messaging.addMessageListener("later", () => true);
  const emit = (request) =>
    chrome.runtime.onMessage.emit({ request }, {}, () => {})[0];
  assert.equal(emit("now"), false);
  assert.equal(emit("later"), true);
  assert.equal(emit("unknown"), false);
});
