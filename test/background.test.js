import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime, settle } from "./helpers/index.js";

const JOBS = "https://www.linkedin.com/jobs/search/";
const FEED = "https://www.linkedin.com/feed/";

const startBackground = async (t, options) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const chrome = fakeChrome(options);
  await loadRuntime("background/background.js", { chrome });
  await settle();
  const argsOf = (api) =>
    chrome.calls.filter((call) => call.api === api).map(({ args }) => args);
  return {
    chrome,
    reloads: () => argsOf("tabs.reload").map(([tabId]) => tabId),
    statusQueries: () => argsOf("tabs.sendMessage").length,
    registrations: () => argsOf("scripting.registerContentScripts").length,
    badge: () => argsOf("action.setBadgeText").at(-1)?.[0].text,
    title: () => argsOf("action.setTitle").at(-1)?.[0].title,
    navigate: async (id, url) => {
      const tab = { id, url };
      chrome.tabs.onUpdated.emit(id, { status: "loading", url }, tab);
      chrome.tabs.onUpdated.emit(id, { status: "complete" }, tab);
      await settle();
    },
  };
};

test("a feed tab open during an update reloads once, on its first job page", async (t) => {
  const tabs = [
    { id: 1, url: JOBS },
    { id: 2, url: FEED },
  ];
  const { chrome, reloads, navigate } = await startBackground(t, { tabs });
  chrome.runtime.onInstalled.emit({
    reason: "update",
    previousVersion: "10.0.3",
  });
  await settle();
  assert.deepEqual(reloads(), [1]);

  await navigate(2, "https://www.linkedin.com/in/someone/");
  assert.deepEqual(reloads(), [1]);
  await navigate(2, JOBS);
  await navigate(2, JOBS);
  assert.deepEqual(reloads(), [1, 2]);
});

test("a tab that was refreshed or closed is not reloaded", async (t) => {
  const tabs = [
    { id: 2, url: FEED },
    { id: 3, url: FEED },
  ];
  const { chrome, reloads, navigate } = await startBackground(t, { tabs });
  chrome.permissions.onAdded.emit({ origins: ["https://*.linkedin.com/*"] });
  await settle();

  const replies = [];
  const keepOpen = chrome.runtime.onMessage.emit(
    { request: "get job board", data: { url: FEED } },
    { tab: tabs[0] },
    (reply) => replies.push(reply),
  );
  chrome.tabs.onRemoved.emit(3, {});
  await settle();
  assert.deepEqual(keepOpen, [false]);
  assert.deepEqual(replies, [undefined]);
  await navigate(2, JOBS);
  await navigate(3, JOBS);
  assert.deepEqual(reloads(), []);
  assert.deepEqual(chrome.storage.session.dump(), {});
});

test("content scripts are registered even when sync storage fails", async (t) => {
  t.mock.method(console, "error", () => {});
  for (const method of ["get", "set", "remove"]) {
    await t.test(method, async (t) => {
      const { chrome, registrations } = await startBackground(t);
      chrome.storage.sync[method] = async () => {
        throw new Error("QUOTA_BYTES quota exceeded");
      };
      chrome.runtime.onInstalled.emit({ reason: "install" });
      await settle();
      assert.equal(registrations(), 1);
    });
  }
});

test("starting the browser registers missing content scripts only", async (t) => {
  const { chrome, registrations } = await startBackground(t);
  chrome.runtime.onStartup.emit();
  chrome.runtime.onStartup.emit();
  await settle();
  assert.equal(registrations(), 1);
});

test("the badge uses the status that the page sent", async (t) => {
  const { chrome, badge, title, statusQueries } = await startBackground(t);
  const send = async (data) => {
    const keepOpen = chrome.runtime.onMessage.emit(
      { request: "refresh popup", data },
      { tab: { id: 1, url: JOBS } },
      () => {},
    );
    assert.deepEqual(keepOpen, [false]);
    await settle();
  };

  await send({ hasListings: true, blockedJobsCount: 3, health: "ok" });
  assert.equal(badge(), "3");
  await send({ hasListings: false, blockedJobsCount: 0, health: "listings" });
  assert.equal(badge(), "?");
  assert.match(title(), /does not recognize the jobs/);
  await send({ hasListings: true, blockedJobsCount: 3, health: "company" });
  assert.equal(badge(), "?");
  assert.match(title(), /company names/);
  await send({ hasListings: false, blockedJobsCount: 0, health: "ok" });
  assert.equal(badge(), "");
  assert.equal(statusQueries(), 0);
});

test("settings that hide jobs refresh the badge", async (t) => {
  const { chrome, badge } = await startBackground(t, {
    tabs: [{ id: 1, url: JOBS }],
    onTabMessage: () => ({ hasListings: true, blockedJobsCount: 5 }),
  });
  await chrome.storage.local.set({ hideSymbols: true });
  await settle();
  assert.equal(badge(), undefined);
  for (const key of ["hideFrenchOnlyJobs", "hideAppliedJobs", "hideViewedJobs"]) {
    chrome.calls.length = 0;
    await chrome.storage.local.set({ [key]: true });
    await settle();
    assert.equal(badge(), "5", key);
  }
});

test("a content script's block is saved and confirmed", async (t) => {
  const KEY = "linkedIn.company.blocked";
  const { chrome } = await startBackground(t, { local: { [KEY]: ["A", "B"] } });
  const send = async (data) => {
    const replies = [];
    const keepOpen = chrome.runtime.onMessage.emit(
      { request: "change blocked", data },
      { tab: { id: 1, url: JOBS } },
      (reply) => replies.push(reply),
    );
    assert.deepEqual(keepOpen, [true]);
    await settle();
    return replies[0];
  };
  assert.deepEqual(await send({ key: KEY, add: ["C"], remove: ["A"] }), {
    saved: true,
  });
  assert.deepEqual(chrome.storage.local.dump()[KEY], ["B", "C"]);
  const reply = await send({ key: "syncError", add: ["C"], remove: [] });
  assert.equal(reply.saved, false);
  assert.ok(!Object.hasOwn(chrome.storage.local.dump(), "syncError"));
});
