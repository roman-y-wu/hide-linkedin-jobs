import assert from "node:assert/strict";
import test from "node:test";
import {
  fakeChrome,
  fakeListing,
  loadContent,
  plain,
  settle,
} from "./helpers/index.js";

const KEY = "linkedIn.company.blocked";
const KEYWORD_KEY = "linkedIn.keyword.blocked";
const attributes = {
  company: {
    id: "company",
    valueMatch: "exact",
    storageKey: KEY,
    valueComposition: [{ selector: ".company", processors: [] }],
  },
  keyword: {
    id: "keyword",
    valueMatch: "pattern",
    removableValues: true,
    storageKey: KEYWORD_KEY,
    valueComposition: [
      {
        processors: [{ process: "subtract", selector: ".hns-container" }],
      },
    ],
  },
};

// The service worker's part
const saveChange = async (area, { key, add, remove }) => {
  const values = new Set([...((await area.get(key))[key] ?? []), ...add]);
  remove.forEach((value) => values.delete(value));
  await area.set({ [key]: [...values] });
  return { saved: true };
};

const createBlocker = (id, blocked, cards = []) => {
  const attribute = attributes[id];
  const chrome = fakeChrome({
    local: { [attribute.storageKey]: blocked },
    onMessage: ({ request, data }) => {
      assert.equal(request, "change blocked");
      return saveChange(chrome.storage.local, data);
    },
  });
  const { AttributeBlocker } = loadContent(
    [
      "modules/keyword-pattern.js",
      "classes/event-dispatcher.js",
      "classes/attribute-blocker.js",
      "modules/attribute-value-getter.js",
    ],
    ["AttributeBlocker"],
    { chrome },
  );
  const hnsMap = new Map();
  const blocker = new AttributeBlocker(
    { titleSelector: ".title" },
    attribute,
    { [attribute.storageKey]: blocked },
    hnsMap,
  );
  const hnss = cards.map((jobListing) => {
    const toggles = new Map();
    const hns = {
      jobListing,
      getToggle: (id, value) => toggles.get(value),
      removeToggle: (id, value) => toggles.delete(value),
      addToggle(attribute, value, isOn, onToggle) {
        if (toggles.has(value) || (attribute.removableValues && !isOn)) return;
        const toggle = { isOn, onToggle };
        toggle.toggleOn = () => (toggle.isOn = true);
        toggle.toggleOff = () => (toggle.isOn = false);
        toggles.set(value, toggle);
      },
      hidden: () => [...toggles].filter(([, t]) => t.isOn).map(([v]) => v),
    };
    hnsMap.set(jobListing, hns);
    blocker.addToggles(hns);
    return hns;
  });
  const dispatch = async (values) => {
    await chrome.storage.local.set({ [attribute.storageKey]: values });
    await settle();
  };
  chrome.storage.local.onChanged.addListener((changes) => {
    if (changes[attribute.storageKey])
      blocker.handleStorageChanges(changes[attribute.storageKey]);
  });
  const stored = () => chrome.storage.local.dump()[attribute.storageKey];
  return { blocker, hnss, stored, setStored: dispatch, chrome };
};

const card = (title, company, rest = "") =>
  fakeListing(`${title}\n${company}\n${rest}`, {
    ".title": title,
    ".company": company,
  });

test("an unusable keyword does not stop the others", () => {
  const { hnss } = createBlocker("keyword", ["(", "/(/", "C++", "Intern"], [
    card("C++ Intern", "Acme"),
    card("Analyst", "Acme"),
  ]);
  assert.deepEqual(hnss[0].hidden(), ["C++", "Intern"]);
  assert.deepEqual(hnss[1].hidden(), []);
});

test("title: keywords ignore the company and need a known title", () => {
  const { hnss } = createBlocker("keyword", ["title:Lead"], [
    card("Data Analyst", "Lead Bank"),
    card("Team Lead", "Acme"),
    fakeListing("Team Lead\nAcme"),
  ]);
  assert.deepEqual(
    hnss.map((hns) => hns.hidden()),
    [[], ["title:Lead"], []],
  );
});

test("a company is recognized with other spaces, capitals or accents", () => {
  const { hnss, blocker } = createBlocker("company", ["Astra  Inc.  ~ X"], [
    card("A", "Astra Inc. ~ X"),
    card("B", "ASTRA\u00a0Inc. ~ X"),
    card("C", "Astra"),
  ]);
  assert.deepEqual(
    hnss.map((hns) => hns.hidden().length),
    [1, 1, 0],
  );
  assert.ok(blocker.valueIsBlocked("astra inc. ~ x"));
});

test("unblocking a company removes every spelling, and only that company", async () => {
  const { hnss, stored } = createBlocker(
    "company",
    ["Astra  Inc", "Astra Inc", "Other"],
    [card("A", "Astra Inc")],
  );
  hnss[0].getToggle("company", "Astra Inc").onToggle();
  await settle();
  assert.deepEqual(hnss[0].hidden(), []);
  assert.deepEqual(plain(stored()), ["Other"]);
});

test("a job stays hidden while another spelling is blocked", async () => {
  const { hnss, setStored } = createBlocker(
    "company",
    ["Astra  Inc", "Astra Inc"],
    [card("A", "Astra Inc")],
  );
  await setStored(["Astra  Inc"]);
  assert.equal(hnss[0].hidden().length, 1);
  await setStored([]);
  assert.equal(hnss[0].hidden().length, 0);
});

test("blocking keeps what another tab stored and does not touch backups", async () => {
  const { blocker, stored, chrome } = createBlocker("company", ["A"]);
  // Not awaited: this tab has not heard of B yet
  chrome.storage.local.set({ [KEY]: ["A", "B"], [`${KEY}.backup`]: ["Z"] });
  blocker.blockValue("C");
  blocker.blockValue("D");
  blocker.unblockValue("A");
  await settle();
  await settle();
  assert.deepEqual(plain(stored()).sort(), ["B", "C", "D"]);
  assert.deepEqual([...blocker.blockedValues].sort(), ["B", "C", "D"]);
  assert.deepEqual(plain(chrome.storage.local.dump()[`${KEY}.backup`]), ["Z"]);
});

test("isCurrent notices another company or keyword, not an empty value", () => {
  const listing = card("Analyst", "Acme");
  const { hnss, blocker } = createBlocker("company", [], [listing]);
  assert.ok(blocker.isCurrent(hnss[0]));
  hnss[0].jobListing = card("Analyst", "");
  assert.ok(blocker.isCurrent(hnss[0]));
  hnss[0].jobListing = card("Analyst", "Other");
  assert.ok(!blocker.isCurrent(hnss[0]));

  const keyword = createBlocker("keyword", ["Intern"], [card("Intern", "A")]);
  const [hns] = keyword.hnss;
  assert.ok(keyword.blocker.isCurrent(hns));
  hns.jobListing = card("Analyst", "A");
  assert.ok(!keyword.blocker.isCurrent(hns));
});

test("many keywords from storage are applied in one go", async () => {
  const listing = card("Senior Intern", "Acme");
  const { hnss, blocker, setStored } = createBlocker("keyword", ["Old"], [listing]);
  let changes = 0;
  blocker.onChanged.addListener(() => changes++);
  let reads = 0;
  Object.defineProperty(listing, "innerText", {
    get: () => (reads++, "Senior Intern\nAcme"),
  });
  await setStored(["Intern", "Senior", "Teller"]);
  assert.deepEqual(hnss[0].hidden().sort(), ["Intern", "Senior"]);
  assert.deepEqual([changes, reads], [1, 1]);
  await setStored(["Senior"]);
  assert.deepEqual(hnss[0].hidden(), ["Senior"]);
});

test("an older list from storage does not undo a block that is being saved", async () => {
  const { blocker, stored } = createBlocker("company", ["A"]);
  blocker.blockValue("B");
  blocker.handleStorageChanges({ newValue: ["A", "C"] });
  assert.deepEqual([...blocker.blockedValues].sort(), ["A", "B", "C"]);
  await settle();
  assert.deepEqual(plain(stored()), ["A", "B"]);
});
