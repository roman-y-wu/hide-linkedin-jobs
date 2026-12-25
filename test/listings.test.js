import assert from "node:assert/strict";
import test from "node:test";
import {
  contentScripts,
  fakeChrome,
  loadContent,
  plain,
  settle,
} from "./helpers/index.js";
import { createPage, h, page } from "./helpers/fake-dom.js";

const attribute = (id, name, extras) => ({
  id,
  name,
  blockButton: false,
  removableValues: false,
  valueMatch: "exact",
  storageKey: `linkedIn.${id}.blocked`,
  ...extras,
});
const jobBoard = {
  id: "linkedIn",
  listingPaths: ["/jobs/"],
  listingSelector: ".card",
  titleSelector: ".title",
  locationSelector: ".location",
  attributes: [
    attribute("keyword", "Keyword", {
      removableValues: true,
      valueMatch: "pattern",
      valueComposition: [
        { processors: [{ process: "subtract", selector: ".hns-container" }] },
      ],
    }),
    attribute("company", "Company", {
      blockButton: true,
      valueComposition: [{ selector: ".company", processors: [] }],
    }),
  ],
};

const createCard = (id, title, company, label = "", place = "Toronto, ON") =>
  h(
    "li",
    { class: "card", ...(id && { "data-job-id": id }) },
    h("a", { class: "title" }, title),
    h("div", { class: "company" }, company),
    h("div", { class: "location" }, place),
    h("p", { class: "label" }, label),
  );

const start = async (cards, { local = {}, url, getJobBoard } = {}) => {
  createPage();
  const list = page.html.querySelector("main");
  list.append(...cards);
  const onNavigate = new Set();
  const messages = [];
  const location = new URL(url ?? "https://www.linkedin.com/jobs/search/");
  const chrome = fakeChrome({
    local,
    onMessage: async ({ request, data }) => {
      messages.push({ request, data });
      if (request === "change blocked") {
        // The service worker's part
        const { [data.key]: values = [] } = await chrome.storage.local.get(data.key);
        const kept = [...values, ...data.add].filter(
          (value) => !data.remove.includes(value),
        );
        await chrome.storage.local.set({ [data.key]: kept });
        return { saved: true };
      }
      if (request !== "get job board") return;
      return getJobBoard ? getJobBoard(data.url) : jobBoard;
    },
  });
  const document = {
    documentElement: page.html,
    body: page.html.querySelector("body"),
    createElement(tag) {
      const element = h(tag);
      if (tag === "template") element.content = element;
      return element;
    },
    querySelector: (selector) => page.html.querySelector(selector),
    querySelectorAll: (selector) => page.html.querySelectorAll(selector),
    addEventListener: (type, listener) =>
      type === "click" && page.clickListeners.push(listener),
    removeEventListener() {},
  };
  const started = [];
  loadContent(
    contentScripts().filter((file) => !file.endsWith("job-description.js")),
    [],
    {
      chrome,
      globals: {
        document,
        location,
        Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
        MutationObserver: page.MutationObserver,
        requestAnimationFrame: (callback) => page.frames.push(callback),
        cancelAnimationFrame: () => (page.frames = []),
        getComputedStyle: () => ({ backgroundColor: "rgb(255, 255, 255)" }),
        matchMedia: () => ({ matches: false, addEventListener() {} }),
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        // The health check is not needed here and would keep the test running
        setInterval: () => 0,
        clearInterval() {},
        jobDescription: {
          start: (companyBlocker) => started.push(companyBlocker),
          stop() {},
        },
        navigation: {
          addEventListener: (type, listener, { once } = {}) =>
            onNavigate.add({ listener, once }),
        },
      },
    },
  );
  await settle();
  await page.paint();
  return {
    list,
    chrome,
    started,
    messages,
    getTabStatus: () => {
      let status;
      chrome.runtime.onMessage.emit(
        { request: "get tab status" },
        {},
        (reply) => (status = reply),
      );
      return plain(status);
    },
    async navigate(href) {
      location.href = new URL(href, location).href;
      for (const entry of [...onNavigate]) {
        if (entry.once) onNavigate.delete(entry);
        entry.listener();
      }
      await settle();
    },
    async set(items) {
      await chrome.storage.local.set(items);
      await settle();
    },
  };
};

const hiddenBy = (card) =>
  card
    .querySelectorAll("[data-hns-blocked-attribute]")
    .map((toggle) => toggle.getAttribute("data-hns-attribute-value"));
const setText = (card, selector, text) => {
  const element = card.querySelector(selector);
  if (element.childNodes[0]) element.childNodes[0].setText(text);
  else element.append(text);
};
const blockCompany = (...names) => ({ "linkedIn.company.blocked": names });
const blockKeyword = (...names) => ({ "linkedIn.keyword.blocked": names });

test("a card used for another job loses the first job's state", async () => {
  const card = createCard("1", "Lead Analyst", "Acme");
  await start([card], {
    local: { ...blockCompany("Acme"), ...blockKeyword("Lead") },
  });
  assert.deepEqual(hiddenBy(card).sort(), ["Acme", "Lead"]);
  card.setAttribute("data-job-id", "2");
  setText(card, ".title", "Teller");
  setText(card, ".company", "Good Bank");
  await page.paint();
  assert.deepEqual(hiddenBy(card), []);
  assert.equal(card.querySelectorAll(".hns-container").length, 1);
});

test("a card that is filled later is hidden then", async () => {
  const card = createCard("", "", "");
  await start([card], { local: blockCompany("Acme") });
  assert.deepEqual(hiddenBy(card), []);
  setText(card, ".title", "Analyst");
  setText(card, ".company", "Acme");
  await page.paint();
  assert.deepEqual(hiddenBy(card), ["Acme"]);
  // Emptied while out of view: the next text decides
  setText(card, ".title", "");
  setText(card, ".company", "");
  await page.paint();
  assert.deepEqual(hiddenBy(card), ["Acme"]);
});

test("an open block menu is not replaced until it closes", async () => {
  const card = createCard("1", "Analyst", "Acme");
  await start([card], { local: blockCompany("Other") });
  card.querySelector(".hns-block-button").click();
  const menu = card.querySelector(".hns-menu");
  assert.ok(menu);
  setText(card, ".company", "Other");
  await page.paint();
  assert.ok(menu.isConnected);
  menu.querySelectorAll("button").at(-1).click();
  await page.paint();
  assert.equal(card.querySelector(".hns-menu"), null);
  assert.deepEqual(hiddenBy(card), ["Other"]);
});

test("a dismissed job is recognized with either apostrophe", async () => {
  for (const apostrophe of ["'", "\u2019"]) {
    const card = createCard("1", "Analyst", "Acme");
    await start([card]);
    setText(card, ".label", `We won${apostrophe}t show you this job again.`);
    await page.paint();
    assert.ok(card.hasAttribute("data-hns-linkedin-dismissed"));
    setText(card, ".label", "");
    await page.paint();
    assert.ok(!card.hasAttribute("data-hns-linkedin-dismissed"));
  }
});

test("applied and viewed jobs are hidden only with their setting", async () => {
  const cards = [
    createCard("1", "Analyst", "Acme", "Applied 2 days ago"),
    createCard("2", "Teller", "Acme", "Viewed"),
    createCard("3", "Applied Scientist", "Applied"),
    createCard("4", "Clerk", "Acme", "Viewed · Promoted"),
    createCard("5", "Applied", "Viewed"),
  ];
  const { set } = await start(cards);
  assert.deepEqual(cards.flatMap(hiddenBy), []);
  await set({ hideAppliedJobs: true });
  assert.deepEqual(cards.map(hiddenBy), [["Applied"], [], [], [], []]);
  await set({ hideViewedJobs: true });
  assert.deepEqual(cards.map(hiddenBy), [
    ["Applied"],
    ["Viewed"],
    [],
    ["Viewed"],
    [],
  ]);
  await set({ hideAppliedJobs: false, hideViewedJobs: false });
  assert.deepEqual(cards.flatMap(hiddenBy), []);
});

test("a job shown again stays shown when its card changes", async () => {
  const card = createCard("1", "Analyst", "Acme", "Applied");
  const { set, list } = await start([card], {
    local: { hideAppliedJobs: true },
  });
  card.querySelector("[data-hns-blocked-attribute]").click();
  assert.deepEqual(hiddenBy(card), []);
  setText(card, ".label", "Applied 1 minute ago");
  await page.paint();
  assert.deepEqual(hiddenBy(card), []);
  // Also when LinkedIn makes a new card for the job
  card.remove();
  const newCard = createCard("1", "Analyst", "Acme", "Applied");
  list.append(newCard);
  await page.paint();
  assert.ok(newCard.querySelector(".hns-container"));
  assert.deepEqual(hiddenBy(newCard), []);
  await set({ hideAppliedJobs: false });
  await set({ hideAppliedJobs: true });
  assert.deepEqual(hiddenBy(newCard), ["Applied"]);
});

test("the open job is never hidden for being applied to or viewed", async () => {
  const open = createCard("1", "Analyst", "Acme", "Viewed");
  const other = createCard("2", "Teller", "Acme");
  const noId = createCard("", "Clerk", "Acme");
  const { navigate } = await start([open, other, noId], {
    local: { hideAppliedJobs: true, hideViewedJobs: true },
    url: "https://www.linkedin.com/jobs/search/?currentJobId=1",
  });
  assert.deepEqual(hiddenBy(open), []);

  // The label can come before the URL changes
  for (const card of [other, noId]) {
    card.querySelector(".title").click();
    setText(card, ".label", "Viewed");
    await page.paint();
    assert.deepEqual(hiddenBy(card), []);
  }
  await navigate("/jobs/search/?currentJobId=2");
  setText(other, ".label", "Applied");
  await page.paint();
  assert.deepEqual(hiddenBy(other), []);
  // Viewed on this page: still shown. Applied to: hidden once it is left.
  await navigate("/jobs/search/?currentJobId=9");
  assert.deepEqual([open, other, noId].map(hiddenBy), [[], ["Applied"], []]);
});

test("French-only jobs follow the card's text", async () => {
  const quebec = "Montréal, QC";
  const card = createCard("", "Préposé aux bénéficiaires", "Hôpital", "", quebec);
  const { set } = await start([card], { local: { hideFrenchOnlyJobs: true } });
  assert.deepEqual(hiddenBy(card), ["French-only"]);
  setText(card, ".title", "Data Analyst");
  await page.paint();
  assert.deepEqual(hiddenBy(card), []);
  setText(card, ".title", "Préposé aux bénéficiaires");
  await page.paint();
  assert.deepEqual(hiddenBy(card), ["French-only"]);
  await set({ hideFrenchOnlyJobs: false });
  assert.deepEqual(hiddenBy(card), []);
});

test("removed cards are released, and moved ones are kept", async () => {
  const cards = [
    createCard("1", "Analyst", "Acme"),
    createCard("2", "Teller", "Acme"),
  ];
  const { list } = await start(cards);
  cards[0].remove();
  list.prepend(cards[1]);
  await page.paint();
  assert.ok(!cards[0].hasAttribute("data-hns-job-listing"));
  assert.equal(cards[0].querySelector(".hns-container"), null);
  assert.equal(cards[1].querySelectorAll(".hns-container").length, 1);
});

test("a card that starts to match later is collected", async () => {
  const card = createCard("1", "Analyst", "Acme");
  card.setAttribute("class", "");
  const { list } = await start([card], { local: blockCompany("Acme") });
  assert.equal(card.querySelector(".hns-container"), null);
  card.setAttribute("class", "card");
  list.append(h("hr"));
  await page.paint();
  assert.deepEqual(hiddenBy(card), ["Acme"]);
});

test("leaving the job pages cleans up, also with a scan pending", async () => {
  const card = createCard("1", "Analyst", "Acme");
  const { list, navigate } = await start([card]);
  const late = createCard("2", "Teller", "Acme");
  list.append(late);
  await navigate("/feed/");
  await page.paint();
  for (const element of [card, late])
    assert.ok(!element.hasAttribute("data-hns-job-listing"));
  await navigate("/jobs/search/");
  assert.ok(late.hasAttribute("data-hns-job-listing"));
});

test("a move to Jobs during the first request is noticed", async () => {
  const requests = [];
  const getJobBoard = (url) =>
    new Promise((resolve) =>
      requests.push(() => resolve(url.includes("/jobs/") ? jobBoard : null)),
    );
  const card = createCard("1", "Analyst", "Acme");
  const { navigate } = await start([card], {
    getJobBoard,
    url: "https://www.linkedin.com/feed/",
  });
  await navigate("/jobs/search/");
  requests.shift()();
  await settle();
  assert.equal(requests.length, 1);
  requests.shift()();
  await settle();
  assert.ok(card.hasAttribute("data-hns-job-listing"));
});

test("the block button goes under the x and stays on the card", async () => {
  const createX = (rect) => Object.assign(h("button"), { rect });
  const tall = createCard("1", "Analyst", "Acme");
  const short = createCard("2", "Analyst", "Acme");
  const other = createCard("3", "Analyst", "Acme");
  short.rect = { left: 0, top: 0, width: 400, height: 64 };
  short.append(createX({ left: 360, top: 8, width: 32, height: 32 }));
  other.append(createX({ left: 8, top: 64, width: 90, height: 32 }));
  await start([tall, short, other]);
  const anchor = (card) => plain(card.querySelector(".hns-container").style.values);
  // The x is added after the card
  tall.append(createX({ left: 344, top: 24, width: 32, height: 32 }));
  await page.paint();
  assert.deepEqual(anchor(tall), {
    "--hns-anchor-top": "56px",
    "--hns-anchor-right": "24px",
  });
  for (const card of [short, other]) card.append(h("i"));
  await page.paint();
  assert.equal(anchor(short)["--hns-anchor-top"], "32px");
  assert.deepEqual(anchor(other), { "--hns-anchor-top": "40px" });
});

test("one storage listener serves all cards", async () => {
  const cards = [1, 2, 3].map((id) => createCard(`${id}`, `Job ${id}`, "Acme"));
  const { set } = await start(cards);
  const label = () =>
    cards[2].querySelector(".hns-block-button").getAttribute("aria-label");
  assert.match(label(), /options/i);
  await set({ blockButtonAttribute: "company" });
  assert.equal(label(), "Block: Company: Acme");
});

test("companyBlocker works for the job details", async () => {
  const card = createCard("7", "Analyst", "Acme");
  const { started, set } = await start([card, createCard("8", "Clerk", "")]);
  const [blocker] = started;
  let changes = 0;
  const unsubscribe = blocker.onChange(() => changes++);
  assert.deepEqual(plain(blocker.getForJob("7")), {
    name: "Acme",
    blocked: false,
  });
  assert.equal(blocker.getForJob("8"), null);
  assert.equal(blocker.getForJob("9"), null);
  assert.equal(blocker.getForJob(undefined), null);
  blocker.toggle("ACME ");
  assert.deepEqual(hiddenBy(card), ["Acme"]);
  assert.ok(blocker.getForJob(7).blocked);
  assert.equal(changes, 1);
  await settle();
  await set(blockCompany());
  assert.deepEqual(hiddenBy(card), []);
  assert.equal(changes, 2);
  unsubscribe();
  blocker.toggle("Acme");
  assert.equal(changes, 2);
});

test("a company called Vue is not a viewed job", async () => {
  const cards = [
    createCard("1", "Analyst", "Vue · London"),
    createCard("2", "Analyst", "VU"),
    createCard("3", "Analyst", "VU", "VU • Amsterdam"),
    createCard("4", "Analyst", "Vue · London", "Viewed"),
  ];
  const board = structuredClone(jobBoard);
  board.attributes[1].valueComposition[0].processors = [
    { process: "replace", pattern: "\\s*[·•].*$", flags: "", replacement: "" },
  ];
  await start(cards, {
    local: { hideViewedJobs: true },
    getJobBoard: () => board,
  });
  assert.deepEqual(cards.map(hiddenBy), [[], [], [], ["Viewed"]]);
});

test("a hidden card that is not displayed is checked again when its text changes", async () => {
  const noId = createCard("", "Analyst", "Acme", "Hybrid");
  const same = createCard("2", "Analyst", "Acme", "Easy Apply");
  const cards = [noId, same];
  // What "Remove hidden jobs" does
  for (const card of cards)
    card.getClientRects = () => (hiddenBy(card).length ? [] : [card.rect]);
  await start(cards, { local: blockKeyword("Hybrid", "Easy Apply") });
  assert.deepEqual(cards.map(hiddenBy), [["Hybrid"], ["Easy Apply"]]);
  const overlay = noId.querySelector(".hns-container");
  noId.append(h("i"));
  await page.paint();
  assert.equal(noId.querySelector(".hns-container"), overlay, "same text");
  setText(noId, ".label", "Remote");
  setText(same, ".label", "Promoted");
  await page.paint();
  assert.deepEqual(cards.map(hiddenBy), [[], []]);
});

test("a reused card is checked again without a known title or company", async () => {
  const card = h("li", { class: "card", "data-job-id": "9" }, h("p", {}, "Analyst"));
  await start([card], { local: blockKeyword("Analyst") });
  assert.deepEqual(hiddenBy(card), ["Analyst"]);
  card.setAttribute("data-job-id", "10");
  setText(card, "p", "Teller");
  await page.paint();
  assert.deepEqual(hiddenBy(card), []);
});

test("other changes on the page share one later scan", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const card = createCard("1", "Analyst", "Acme");
  const { list } = await start([card]);
  const { querySelectorAll } = page.html;
  let scans = 0;
  page.html.querySelectorAll = (selector) => {
    if (selector === jobBoard.listingSelector) scans++;
    return querySelectorAll.call(page.html, selector);
  };
  for (let i = 0; i < 5; i++) {
    list.append(h("i"));
    await page.paint();
  }
  assert.equal(scans, 0);
  card.remove();
  await page.paint();
  t.mock.timers.tick(200);
  assert.equal(scans, 1);
  assert.ok(!card.hasAttribute("data-hns-job-listing"));
  await page.paint();
  t.mock.timers.tick(200);
  assert.equal(scans, 1, "nor does its own overlay cause one");
});

test("the page reports how many jobs are blocked, and when that changes", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const cards = [
    createCard("1", "Analyst", "Acme"),
    createCard("2", "Teller", "Bank", "Applied"),
  ];
  const { set, messages, getTabStatus } = await start(cards, {
    local: blockCompany("Acme"),
  });
  const isStatus = ({ request }) => request === "refresh popup";
  const reported = () => {
    messages.length = 0;
    t.mock.timers.tick(150);
    return messages.filter(isStatus).map(({ data }) => data.blockedJobsCount);
  };
  assert.deepEqual(reported(), [1]);
  assert.equal(getTabStatus().hasListings, true);
  assert.equal(getTabStatus().blockedJobsCount, 1);
  await set({ hideAppliedJobs: true });
  assert.deepEqual(reported(), [2]);
  assert.equal(getTabStatus().blockedJobsCount, 2);
  cards[1].querySelector("[data-hns-blocked-attribute]").click();
  assert.deepEqual(reported(), [1]);
});

test("a script left over from before a reload ends quietly", async () => {
  let requests = 0;
  const { navigate, chrome } = await start([], {
    url: "https://www.linkedin.com/feed/",
    getJobBoard: () => void requests++,
  });
  assert.equal(requests, 1);
  delete chrome.runtime.id;
  await navigate("/jobs/search/");
  assert.equal(requests, 1);
});
