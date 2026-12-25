// Runs job-description.js against a small fake DOM. The markup follows what the
// code expects of LinkedIn, so it does not prove that the selectors work there.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadContent, settle } from "./helpers/index.js";

// --- A DOM with just what job-description.js uses ---

const parseCompound = (source) => {
  const checks = [];
  const pattern =
    /^(?:(\*|[a-z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:(\*?=)["']([^"']*)["'])?\])/i;
  for (let rest = source; rest; ) {
    const match = rest.match(pattern);
    if (!match) throw new Error(`Selector not supported: ${source}`);
    const [whole, tag, className, id, name, operator, value] = match;
    if (tag && tag !== "*") checks.push((el) => el.localName === tag);
    if (className) checks.push((el) => el.classList.contains(className));
    if (id) checks.push((el) => el.getAttribute("id") === id);
    if (name)
      checks.push((el) => {
        const actual = el.getAttribute(name);
        if (actual === null) return false;
        if (!operator) return true;
        return operator === "=" ? actual === value : actual.includes(value);
      });
    rest = rest.slice(whole.length);
  }
  return (el) => checks.every((check) => check(el));
};
const matches = (el, selector) =>
  selector.split(",").some((part) => {
    const compounds = part.trim().split(/\s+/).map(parseCompound);
    if (!compounds.pop()(el)) return false;
    let ancestor = el.parentElement;
    while (compounds.length) {
      const check = compounds.pop();
      while (ancestor && !check(ancestor)) ancestor = ancestor.parentElement;
      if (!ancestor) return false;
      ancestor = ancestor.parentElement;
    }
    return true;
  });

const createPage = () => {
  const observers = [];
  const notify = (type) => {
    for (const observer of observers)
      if (observer.options?.[type]) {
        observer.records.push({ type });
        queueMicrotask(() => {
          if (observer.records.length) observer.callback(observer.takeRecords());
        });
      }
  };

  class Node {
    parentElement = null;
    get isConnected() {
      return this === document.body || !!this.parentElement?.isConnected;
    }
    remove() {
      const { parentElement } = this;
      if (!parentElement) return;
      const connected = this.isConnected;
      parentElement.childNodes.splice(parentElement.childNodes.indexOf(this), 1);
      this.parentElement = null;
      if (connected) notify("childList");
    }
    compareDocumentPosition(other) {
      const all = document.body.nodes();
      return all.indexOf(this) < all.indexOf(other) ? 4 : 2;
    }
    contains(other) {
      for (let node = other; node; node = node.parentElement)
        if (node === this) return true;
      return false;
    }
  }
  class Text extends Node {
    constructor(data) {
      super();
      this.content = data;
    }
    get data() {
      return this.content;
    }
    set data(data) {
      this.content = data;
      if (this.isConnected) notify("characterData");
    }
    get textContent() {
      return this.content;
    }
  }
  class Element extends Node {
    childNodes = [];
    attributes = new Map();
    listeners = [];
    style = {};
    height = 20;
    constructor(tag) {
      super();
      this.localName = tag;
    }
    get children() {
      return this.childNodes.filter((node) => node instanceof Element);
    }
    get childElementCount() {
      return this.children.length;
    }
    get offsetHeight() {
      return this.isConnected ? this.height : 0;
    }
    get className() {
      return this.getAttribute("class") ?? "";
    }
    set className(value) {
      this.setAttribute("class", value);
    }
    get classList() {
      const names = this.className.split(" ");
      return { contains: (name) => names.includes(name) };
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }
    get textContent() {
      return this.childNodes.map((node) => node.textContent).join("");
    }
    set textContent(text) {
      for (const node of [...this.childNodes]) node.remove();
      this.append(text);
    }
    nodes() {
      return [
        this,
        ...this.childNodes.flatMap((node) =>
          node instanceof Element ? node.nodes() : [node],
        ),
      ];
    }
    querySelectorAll(selector) {
      return this.nodes()
        .slice(1)
        .filter((node) => node instanceof Element && matches(node, selector));
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    closest(selector) {
      for (let el = this; el; el = el.parentElement)
        if (matches(el, selector)) return el;
      return null;
    }
    insert(node, index) {
      const added = typeof node === "string" ? new Text(node) : node;
      added.remove();
      added.parentElement = this;
      this.childNodes.splice(index, 0, added);
      if (this.isConnected) notify("childList");
    }
    append(...nodes) {
      for (const node of nodes) this.insert(node, this.childNodes.length);
    }
    before(node) {
      const { parentElement } = this;
      parentElement.insert(node, parentElement.childNodes.indexOf(this));
    }
    after(node) {
      const { parentElement } = this;
      parentElement.insert(node, parentElement.childNodes.indexOf(this) + 1);
    }
    addEventListener(type, listener) {
      this.listeners.push(listener);
    }
    click() {
      const event = { preventDefault() {}, stopPropagation() {} };
      this.listeners.forEach((listener) => listener(event));
    }
    focus() {
      document.activeElement = this;
    }
    blur() {
      if (document.activeElement === this)
        document.activeElement = document.body;
    }
    getBoundingClientRect() {
      return { top: 0, height: this.height };
    }
  }

  class Range {
    setStart(node, offset) {
      Object.assign(this, { startContainer: node, startOffset: offset });
    }
    setEnd(node, offset) {
      Object.assign(this, { endContainer: node, endOffset: offset });
    }
    selectNode(node) {
      this.setStart(node.parentElement, 0);
      this.setEnd(node.parentElement, 1);
      this.selected = node;
    }
    get collapsed() {
      return (
        this.startContainer === this.endContainer &&
        this.startOffset === this.endOffset
      );
    }
    getBoundingClientRect() {
      return { top: 1000 };
    }
  }
  class MutationObserver {
    records = [];
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target, options) {
      this.options = options;
    }
    disconnect() {
      this.options = undefined;
      this.records = [];
    }
    takeRecords() {
      return this.records.splice(0);
    }
  }

  const document = {
    createElement: (tag) => new Element(tag),
    createTreeWalker: (root) => {
      const texts = root.nodes().filter((node) => node instanceof Text);
      return { nextNode: () => texts.shift() ?? null };
    },
    querySelectorAll: (selector) => document.body.querySelectorAll(selector),
    querySelector: (selector) => document.body.querySelector(selector),
  };
  document.body = new Element("body");
  document.documentElement = new Element("html");
  document.activeElement = document.body;

  const page = {
    document,
    scrolls: [],
    listeners: {},
    reducedMotion: false,
    highlights: new Map(),
    ranges: [],
  };
  page.globals = {
    document,
    Date: globalThis.Date,
    location: { search: "?currentJobId=1", pathname: "/jobs/search/" },
    Range: class extends Range {
      constructor() {
        super();
        page.ranges.push(this);
      }
    },
    NodeFilter: { SHOW_TEXT: 4 },
    MutationObserver,
    CSS: { highlights: page.highlights },
    Highlight: class {
      constructor(...ranges) {
        this.ranges = ranges;
      }
    },
    getComputedStyle: (el) => ({ overflowY: "visible", ...el.style }),
    matchMedia: () => ({ matches: page.reducedMotion }),
    innerHeight: 900,
    scrollBy: (options) => page.scrolls.push(options),
    addEventListener: (type, listener) => (page.listeners[type] = listener),
  };
  return page;
};

// --- Markup ---

const setup = async (t, { settings = {}, blocker, search, parsers } = {}) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const page = createPage();
  if (search) Object.assign(page.globals.location, search);
  const { document } = page;
  const h = (tag, attributes = {}, ...children) => {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes))
      el.setAttribute(name, value);
    el.append(...children);
    return el;
  };
  const chrome = fakeChrome({ local: settings });
  // parsers replaces some of jobText's functions
  const { jobText } = loadContent(["modules/job-text.js"], ["jobText"]);
  const { jobDescription } = loadContent(
    ["modules/job-description.js"],
    ["jobDescription"],
    {
      chrome,
      globals: { ...page.globals, jobText: { ...jobText, ...parsers } },
    },
  );
  const pillRow = (...texts) => {
    const row = h("div", {}, ...texts.map((text) => h("a", {}, h("span", {}, text))));
    row.style = { display: "flex", flexDirection: "row", flexWrap: "wrap" };
    for (const span of row.querySelectorAll("span")) {
      span.height = 32;
      span.style = { borderTopLeftRadius: "16px" };
    }
    return row;
  };
  const describe = (text, heading = "About the job") => {
    const textBox = h("span", { "data-testid": "expandable-text-box" }, text);
    const section = h("section", {}, h("h2", {}, heading), h("p", {}, textBox));
    return { section, textBox };
  };
  const about = (industry, size, heading = "About the company") =>
    h(
      "section",
      {},
      h("h2", {}, heading),
      h("p", {}, h("span", {}, industry), h("i", {}, "•"), h("span", {}, size)),
    );
  const pane = h("div", { "data-sdui-screen": "x.JobDetails" });
  document.body.append(pane);

  const pass = async (ms = 200) => {
    await settle();
    t.mock.timers.tick(ms);
    await settle();
  };
  return {
    ...page,
    page,
    h,
    pane,
    chrome,
    jobDescription,
    pillRow,
    describe,
    about,
    pass,
    start: async () => {
      await jobDescription.start(blocker);
      await pass();
    },
    goTo: (id) => (page.globals.location.search = `?currentJobId=${id}`),
    summaries: () => document.querySelectorAll(".hns-experience"),
    // { Experience: ["8 years"], Pay: ["—"], ... }
    rows: () =>
      Object.fromEntries(
        document
          .querySelectorAll(".hns-experience-row")
          .map((row) => row.children.map((el) => el.textContent))
          .map(([label, ...chips]) => [label, chips]),
      ),
    chip: (text) =>
      document
        .querySelectorAll(".hns-experience-chip")
        .find((el) => el.textContent === text),
  };
};

const jobA = "You need 8 years of experience. Salary: $90,000 - $110,000";
const jobB = "You need 3 years of experience.";

// --- Tests ---

test("the summary shows what the description says, without a blocker", async (t) => {
  const s = await setup(t);
  s.pane.append(
    s.describe(jobA).section,
    s.about("Software Development", "51-200 employees"),
  );
  await s.start();
  assert.deepEqual(s.rows(), {
    Experience: ["8 years"],
    Pay: ["$90,000 - $110,000"],
    Company: ["Software Development", "51-200 employees"],
    People: ["—"],
  });
  assert.deepEqual([...s.highlights.keys()], [
    "hns-years-red",
    "hns-years-salary",
  ]);
});

test("the previous job's facts go as soon as another job is loading", async (t) => {
  const s = await setup(t);
  const a = s.describe(jobA);
  s.pane.append(a.section);
  await s.start();
  s.goTo(2);
  a.section.remove();
  await s.pass();
  assert.equal(s.summaries().length, 0);
  assert.equal(s.highlights.size, 0);
  s.pane.append(s.describe(jobB).section);
  await s.pass();
  assert.deepEqual(s.rows().Experience, ["3 years"]);
});

test("a job that is only rendering again keeps its summary for a moment", async (t) => {
  const s = await setup(t);
  const a = s.describe(jobA);
  s.pane.append(s.pillRow("Remote"), a.section);
  await s.start();
  a.section.remove();
  await s.pass();
  assert.equal(s.summaries().length, 1);
  // No mutation follows, so this needs its own timer
  await s.pass(1000);
  assert.equal(s.summaries().length, 0);
});

test("a job never shows with the previous job's description", async (t) => {
  const s = await setup(t);
  const a = s.describe(jobA);
  s.pane.append(a.section);
  await s.start();
  s.goTo(2);
  s.document.body.append(s.h("i"));
  await s.pass();
  assert.equal(s.summaries().length, 0);
  a.textBox.childNodes[0].data = jobB;
  await s.pass();
  assert.deepEqual(s.rows().Experience, ["3 years"]);
});

test("two jobs with the same description both get a summary", async (t) => {
  const s = await setup(t);
  s.pane.append(s.describe(jobA).section);
  await s.start();
  s.goTo(2);
  s.document.body.append(s.h("i"));
  await s.pass();
  assert.equal(s.summaries().length, 0);
  await s.pass(1500);
  assert.deepEqual(s.rows().Experience, ["8 years"]);
});

test("a job id that is added to the URL later is the same job", async (t) => {
  const s = await setup(t, { search: { search: "" } });
  s.pane.append(s.describe(jobA).section);
  await s.start();
  const [summary] = s.summaries();
  s.goTo(1);
  s.document.body.append(s.h("i"));
  await s.pass();
  assert.equal(s.summaries()[0], summary);
});

test("text that changes in place is noticed, and lost highlights come back", async (t) => {
  const s = await setup(t);
  const about = s.about("Software Development", "51-200 employees");
  s.pane.append(s.describe(jobA).section, about);
  await s.start();
  about.querySelectorAll("span")[1].childNodes[0].data = "10,001+ employees";
  await s.pass();
  assert.deepEqual(s.rows().Company[1], "10,001+ employees");

  const before = s.highlights.get("hns-years-red");
  for (const range of before.ranges) range.endOffset = range.startOffset;
  s.document.body.append(s.h("i"));
  await s.pass();
  assert.notEqual(s.highlights.get("hns-years-red"), before);
});

test("the summary does not react to its own changes", async (t) => {
  const s = await setup(t);
  s.pane.append(s.pillRow("Remote"), s.describe(jobA).section);
  await s.start();
  const [summary] = s.summaries();
  const { length } = s.ranges;
  let passes = 0;
  const { querySelectorAll } = s.document;
  s.document.querySelectorAll = (selector) => {
    passes++;
    return querySelectorAll(selector);
  };
  for (let i = 0; i < 10; i++) await s.pass(1000);
  assert.equal(passes, 0);
  assert.equal(s.ranges.length, length);
  s.document.querySelectorAll = querySelectorAll;
  assert.equal(s.summaries()[0], summary);
});

test("LinkedIn's own pay pill is used only when the description has no pay", async (t) => {
  const s = await setup(t);
  const { section, textBox } = s.describe(jobB);
  s.pane.append(s.pillRow("CA$90K/yr - CA$110K/yr", "Remote"), section);
  await s.start();
  assert.deepEqual(s.rows().Pay, ["CA$90K/yr - CA$110K/yr"]);
  const chip = s.chip("CA$90K/yr - CA$110K/yr");
  assert.equal(chip.title, "Pay listed by LinkedIn");
  assert.equal(chip.localName, "span");
  textBox.childNodes[0].data = jobA;
  await s.pass();
  assert.deepEqual(s.rows().Pay, ["$90,000 - $110,000"]);
});

test("the summary moves under pills that load late", async (t) => {
  const s = await setup(t);
  s.pane.append(s.describe(jobB).section);
  await s.start();
  assert.equal(s.summaries()[0].getAttribute("data-hns-placement"), null);
  const pills = s.pillRow("$90K/yr - $110K/yr");
  s.pane.insert(pills, 0);
  await s.pass(200);
  await s.pass(1000);
  assert.equal(s.summaries().length, 1);
  assert.equal(s.pane.children[1], s.summaries()[0]);
  assert.deepEqual(s.rows().Pay, ["$90K/yr - $110K/yr"]);
});

const addMoreButton = (s, textBox, onClick = () => {}) => {
  const button = s.h("button", { "data-testid": "expandable-text-button" }, "more");
  button.clicks = 0;
  button.addEventListener("click", () => {
    button.clicks++;
    onClick();
  });
  textBox.append(button);
  return button;
};

test("the description is expanded once, so See less keeps working", async (t) => {
  const s = await setup(t);
  const { section, textBox } = s.describe(jobA);
  const button = addMoreButton(s, textBox, () => (textBox.height = 500));
  s.pane.append(section);
  await s.start();
  for (let i = 0; i < 4; i++) {
    s.document.body.append(s.h("i"));
    await s.pass();
    textBox.height = 20;
  }
  assert.equal(button.clicks, 1);
});

test("a more button that comes after the text is still clicked", async (t) => {
  const s = await setup(t);
  const { section, textBox } = s.describe(jobA);
  s.pane.append(section);
  await s.start();
  const button = addMoreButton(s, textBox, () => (textBox.height = 500));
  await s.pass();
  for (let i = 0; i < 4; i++) {
    s.document.body.append(s.h("i"));
    await s.pass();
    textBox.height = 20;
  }
  assert.equal(button.clicks, 1);
});

test("a click on more that does nothing is tried three times at most", async (t) => {
  const s = await setup(t);
  const { section, textBox } = s.describe(jobA);
  const button = addMoreButton(s, textBox);
  s.pane.append(section);
  await s.start();
  for (let i = 0; i < 5; i++) {
    s.document.body.append(s.h("i"));
    await s.pass();
  }
  assert.equal(button.clicks, 3);
});

test("expanding gives the keyboard focus back", async (t) => {
  const s = await setup(t);
  const card = s.h("a", {}, "Job card");
  const { section, textBox } = s.describe(jobA);
  addMoreButton(s, textBox, () => {
    textBox.height = 500;
    textBox.focus();
  });
  s.document.body.append(card);
  s.pane.append(section);
  card.focus();
  await s.start();
  await s.pass(100);
  assert.equal(s.document.activeElement, card);

  // Nothing had the focus: do not leave it on the text
  const second = await (async () => {
    s.goTo(2);
    section.remove();
    const next = s.describe(jobB);
    addMoreButton(s, next.textBox, () => next.textBox.focus());
    s.document.body.focus();
    s.pane.append(next.section);
    return next;
  })();
  await s.pass();
  assert.equal(s.document.activeElement, second.textBox);
  await s.pass(100);
  assert.equal(s.document.activeElement, s.document.body);
});

test("a jump stops when the user or the page moves on", async (t) => {
  const s = await setup(t);
  s.pane.append(s.describe(jobA).section);
  await s.start();
  s.chip("8 years").click();
  assert.equal(s.scrolls.length, 1);
  assert.equal(s.scrolls[0].behavior, "smooth");
  await s.pass(700);
  assert.equal(s.scrolls.length, 2);
  s.listeners.pointerdown();
  await s.pass(700);
  assert.equal(s.scrolls.length, 2);

  s.page.reducedMotion = true;
  s.chip("8 years").click();
  assert.equal(s.scrolls[2].behavior, "instant");
  s.jobDescription.stop();
  await s.pass(700);
  assert.equal(s.scrolls.length, 3);
  assert.equal(s.summaries().length, 0);
});

test("French headings are recognised", async (t) => {
  const s = await setup(t);
  s.pane.append(
    s.describe(jobB, "À propos de l’offre d’emploi").section,
    s.about("Dotation et recrutement", "51-200 employees", "À propos de l'entreprise"),
  );
  await s.start();
  assert.deepEqual(s.rows().Experience, ["3 years"]);
  assert.deepEqual(s.rows().Company, [
    "Dotation et recrutement",
    "51-200 employees",
  ]);
});

test("in another language the longest text box that is not the company's is used", async (t) => {
  const s = await setup(t);
  s.pane.append(
    s.describe("Short note", "Hinweis").section,
    s.describe(jobB, "Über die Stelle").section,
    s.describe(`${jobA} ${jobA}`, "About the company").section,
  );
  await s.start();
  assert.deepEqual(s.rows().Experience, ["3 years"]);
});

const fakeBlocker = (cards = {}) => {
  const blocked = new Set();
  const callbacks = new Set();
  return {
    blocked,
    getForJob: (id) =>
      cards[id] ? { name: cards[id], blocked: blocked.has(cards[id]) } : null,
    isBlocked: (name) => blocked.has(name),
    toggle(name) {
      if (!blocked.delete(name)) blocked.add(name);
      callbacks.forEach((callback) => callback());
    },
    onChange(callback) {
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    },
  };
};

test("a staffing agency stands out and can be blocked from the details", async (t) => {
  const blocker = fakeBlocker({ 1: "Acme Talent" });
  const s = await setup(t, { blocker });
  s.pane.append(
    s.describe(jobB).section,
    s.about("Staffing and Recruiting", "51-200 employees"),
  );
  await s.start();
  assert.equal(
    s.chip("Staffing and Recruiting").getAttribute("data-hns-level"),
    "warning",
  );
  const block = s.chip("Block company");
  assert.equal(block.title, "Hide all jobs from Acme Talent");
  block.focus();
  block.click();
  assert.deepEqual([...blocker.blocked], ["Acme Talent"]);
  await s.pass();
  const unblock = s.chip("Unblock company");
  assert.equal(s.document.activeElement, unblock);

  // Unblocked somewhere else, such as on the card
  blocker.toggle("Acme Talent");
  await s.pass();
  assert.ok(s.chip("Block company"));

  // The tab moved on before the summary did
  s.goTo(2);
  s.chip("Block company").click();
  assert.equal(blocker.blocked.size, 0);
});

test("without a card the company link above the description names the company", async (t) => {
  const blocker = fakeBlocker();
  const s = await setup(t, { blocker });
  s.pane.append(
    s.h("a", { href: "/company/acme/" }, s.h("i")),
    s.h("a", { href: "/company/acme/" }, " Acme \n Inc. · Toronto"),
    s.describe(jobB).section,
    s.h("a", { href: "/company/other/" }, "Other"),
  );
  await s.start();
  s.chip("Block company").click();
  assert.deepEqual([...blocker.blocked], ["Acme Inc."]);
});

test("a company link below the description is never offered for blocking", async (t) => {
  const s = await setup(t, { blocker: fakeBlocker() });
  s.pane.append(
    s.describe(jobB).section,
    s.h("a", { href: "/company/other/" }, "Other"),
  );
  await s.start();
  assert.equal(s.chip("Block company"), undefined);
});

test("requirements get a row after Experience, only when there are any", async (t) => {
  // The real parser has its own tests
  const findRequirements = (text) =>
    [...text.matchAll(/fluency in french/gi)].map(({ 0: match, index }) => ({
      start: index,
      end: index + match.length,
      text: match,
      group: "requirements",
      level: "required",
    }));
  const s = await setup(t, { parsers: { findRequirements } });
  const { section, textBox } = s.describe(jobB);
  s.pane.append(section);
  await s.start();
  assert.ok(!("Requirements" in s.rows()));
  textBox.childNodes[0].data =
    `${jobB} Fluency in French is required. Fluency in French is required.`;
  await s.pass();
  assert.deepEqual(Object.keys(s.rows()).slice(0, 3), [
    "Experience",
    "Requirements",
    "Pay",
  ]);
  assert.deepEqual(s.rows().Requirements, ["Fluency in French"]);
  assert.equal(s.highlights.get("hns-years-required").ranges.length, 2);
});

test("turning the setting off removes everything", async (t) => {
  const s = await setup(t);
  s.pane.append(s.describe(jobA).section);
  await s.start();
  await s.chrome.storage.local.set({ highlightExperience: false });
  await s.pass();
  assert.equal(s.summaries().length, 0);
  assert.equal(s.highlights.size, 0);
  s.pane.append(s.h("i"));
  await s.pass(2000);
  assert.equal(s.summaries().length, 0);
});
