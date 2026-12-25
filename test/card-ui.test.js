import assert from "node:assert/strict";
import test from "node:test";
import { loadContent, readExtensionFile } from "./helpers/index.js";

// Just enough DOM for the card UI. It has no layout or real focus rules.
const attributePattern = /([\w-]+)(?:="([^"]*)")?/g;
class FakeElement {
  constructor(tagName) {
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    this.children = [];
    this.listeners = {};
    this.parent = null;
    this.text = "";
    this.classList = {
      add: (name) => (this.className = `${this.className} ${name}`.trim()),
    };
  }
  get className() {
    return this.getAttribute("class") ?? "";
  }
  set className(value) {
    this.setAttribute("class", value);
  }
  get id() {
    return this.getAttribute("id") ?? "";
  }
  set id(value) {
    this.setAttribute("id", value);
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join("");
  }
  set textContent(value) {
    this.children = [];
    this.text = value;
  }
  get firstElementChild() {
    return this.children[0];
  }
  set innerHTML(html) {
    let parent = this;
    for (const [, close, name, attributes, selfClosing, text] of html.matchAll(
      /<(\/?)([\w-]+)([^>]*?)(\/?)>|([^<]+)/g,
    )) {
      if (text !== undefined) parent.text += text.trim();
      else if (close) parent = parent.parent;
      else {
        const child = new FakeElement(name);
        for (const [, key, value = ""] of attributes.matchAll(attributePattern))
          child.setAttribute(key, value);
        parent.append(child);
        if (!selfClosing) parent = child;
      }
    }
  }
  cloneNode() {
    const clone = new FakeElement(this.tagName);
    clone.attributes = new Map(this.attributes);
    clone.text = this.text;
    clone.append(...this.children.map((child) => child.cloneNode()));
    return clone;
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  insert(index, children) {
    for (const child of children) {
      child.remove();
      child.parent = this;
    }
    this.children.splice(index, 0, ...children);
  }
  append(...children) {
    this.insert(this.children.length, children);
  }
  prepend(...children) {
    this.insert(0, children);
  }
  insertAdjacentElement(position, element) {
    assert.equal(position, "afterend");
    this.parent.insert(this.parent.children.indexOf(this) + 1, [element]);
  }
  remove() {
    if (this.parent)
      this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  matches(selector) {
    if (selector[0] === ".")
      return this.className.split(" ").includes(selector.slice(1));
    if (selector[0] === "[") {
      const [, name, , value] = /^\[([\w-]+)(="(.*)")?\]$/.exec(selector);
      return value === undefined
        ? this.hasAttribute(name)
        : this.getAttribute(name) === value;
    }
    return this.tagName === selector.toUpperCase();
  }
  querySelectorAll(selector) {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  removeEventListener(type, listener) {
    this.listeners[type] = this.listeners[type]?.filter((l) => l !== listener);
  }
  // Returns the event. Document listeners are all capturing ones here.
  dispatch(type, details = {}) {
    const path = [];
    for (let node = this; node; node = node.parent) path.push(node);
    let stopped = false;
    const event = {
      target: this,
      composedPath: () => path,
      preventDefault: () => (event.defaultPrevented = true),
      stopPropagation: () => (stopped = true),
      ...details,
    };
    const root = path.at(-1);
    for (const node of new Set([root, ...path])) {
      if (stopped) break;
      for (const listener of [...(node.listeners[type] ?? [])]) listener(event);
    }
    return event;
  }
  click() {
    this.dispatch("click");
  }
  focus() {
    FakeElement.focused = this;
  }
  getAnimations() {
    return [];
  }
}

const setUp = () => {
  FakeElement.focused = undefined;
  const document = new FakeElement("document");
  document.documentElement = new FakeElement("html");
  document.append(document.documentElement);
  document.createElement = (name) => {
    const element = new FakeElement(name);
    if (name === "template") element.content = element;
    return element;
  };
  const observers = [];
  class MutationObserver {
    constructor(callback) {
      this.callback = callback;
      observers.push(this);
    }
    observe(target) {
      this.target = target;
    }
    disconnect() {
      this.target = undefined;
    }
  }
  const storageCalls = [];
  const chrome = {
    storage: {
      local: {
        get: () => storageCalls.push("get"),
        onChanged: { addListener: () => storageCalls.push("addListener") },
      },
    },
  };
  const { ui } = loadContent(
    [
      "modules/keyword-pattern.js",
      "modules/ui/ui.js",
      "modules/ui/hns-container.js",
      "modules/ui/hns-block-attribute-toggle.js",
      "modules/ui/hns-menu.js",
    ],
    ["ui"],
    { chrome, globals: { document, MutationObserver } },
  );

  const attributes = {
    company: { id: "company", name: "Company", blockButton: true },
    job: { id: "job", name: "Job", blockButton: true },
    keyword: { id: "keyword", name: "Keyword", removableValues: true },
  };
  const blockedKeywords = [];
  const addCard = ({ tagName = "li", company = "Acme" } = {}) => {
    const card = new FakeElement(tagName);
    const title = new FakeElement("a");
    const dismiss = new FakeElement("button");
    card.append(title, dismiss);
    document.documentElement.append(card);
    const keywordBlocker = {
      attribute: attributes.keyword,
      blockValue: (value) => {
        blockedKeywords.push(value);
        hns.addToggle(attributes.keyword, value, true, () => {
          hns.getToggle("keyword", value).toggleOff();
          hns.removeToggle("keyword", value);
        });
      },
    };
    const hns = ui.createComponent("hns-container", "linkedIn", [
      keywordBlocker,
    ]);
    hns.jobListing = card;
    for (const [id, value] of [
      ["company", company],
      ["job", `${company}: Analyst`],
    ])
      hns.addToggle(attributes[id], value, false, () => {
        const toggle = hns.getToggle(id, value);
        if (toggle.element.hasAttribute("data-hns-blocked-attribute"))
          toggle.toggleOff();
        else toggle.toggleOn();
      });
    card.append(hns.element);
    return {
      card,
      title,
      dismiss,
      hns,
      button: hns.element.querySelector(".hns-block-button"),
      getMenu: () => hns.element.querySelector(".hns-menu"),
      toggle: (id) =>
        hns.element.querySelector(`[data-hns-attribute="${id}"]`),
    };
  };
  const openMenu = (options) => {
    const card = addCard(options);
    card.button.click();
    return { ...card, input: card.getMenu().querySelector("input") };
  };
  return {
    document,
    observers,
    storageCalls,
    blockedKeywords,
    addCard,
    openMenu,
  };
};

const pressEnter = (input, value) => {
  input.value = value;
  return input.dispatch("keydown", { key: "Enter" });
};

test("cards add no storage listener and read no storage", () => {
  const { addCard, storageCalls } = setUp();
  addCard();
  assert.deepEqual(storageCalls, []);
});

test("the block button follows the attribute setting", () => {
  const { addCard } = setUp();
  const { hns, button, toggle, getMenu } = addCard();

  hns.updateBlockButton("company");
  assert.equal(button.getAttribute("aria-label"), "Block: Company: Acme");
  assert.equal(button.hasAttribute("aria-expanded"), false);
  button.click();
  assert.ok(toggle("company").hasAttribute("data-hns-blocked-attribute"));
  assert.equal(getMenu(), null);
  toggle("company").click();

  for (const setting of [undefined, "ask"]) {
    hns.updateBlockButton(setting);
    assert.equal(
      button.getAttribute("aria-label"),
      "Block options for Acme: Analyst",
    );
    assert.equal(button.getAttribute("aria-haspopup"), "dialog");
    assert.equal(button.getAttribute("aria-expanded"), "false");
  }
});

test("a toggle's label says what it does, without a pressed state", () => {
  const { addCard } = setUp();
  const company = addCard().toggle("company");
  assert.equal(company.getAttribute("aria-label"), "Block: Company: Acme");
  company.click();
  assert.equal(company.getAttribute("aria-label"), "Unblock: Company: Acme");
  assert.equal(company.hasAttribute("aria-pressed"), false);
});

test("the open menu is the dialog its button controls", () => {
  const { openMenu } = setUp();
  const { button, getMenu, input } = openMenu();
  assert.equal(button.getAttribute("aria-expanded"), "true");
  assert.equal(getMenu().getAttribute("role"), "dialog");
  assert.equal(getMenu().id, button.getAttribute("aria-controls"));
  assert.equal(FakeElement.focused, input);
});

test("Escape and Cancel close the menu and return focus", () => {
  const { openMenu, document } = setUp();
  for (const close of [
    ({ input }) => input.dispatch("keydown", { key: "Escape" }),
    ({ getMenu }) => getMenu().querySelector(".black-button").click(),
  ]) {
    const card = openMenu();
    close(card);
    assert.equal(card.getMenu(), null);
    assert.equal(card.button.getAttribute("aria-expanded"), "false");
    assert.equal(FakeElement.focused, card.button);
  }
  assert.equal(document.listeners.keydown.length, 0);
  assert.equal(document.listeners.pointerdown.length, 0);
});

test("a press outside closes the menu and leaves focus alone", () => {
  const { openMenu, document } = setUp();
  const { input, getMenu, button } = openMenu();
  input.dispatch("pointerdown");
  assert.ok(getMenu());
  document.documentElement.dispatch("pointerdown");
  assert.equal(getMenu(), null);
  assert.equal(button.getAttribute("aria-expanded"), "false");
  assert.equal(FakeElement.focused, input);
});

test("opening another card's menu closes the first one", () => {
  const { openMenu } = setUp();
  const first = openMenu();
  const second = openMenu({ company: "Other" });
  assert.equal(first.getMenu(), null);
  assert.equal(first.button.getAttribute("aria-expanded"), "false");
  assert.ok(second.getMenu());
  assert.equal(FakeElement.focused, second.input);
});

test("a menu row blocks its attribute and focuses the toggle", () => {
  const { openMenu } = setUp();
  const { getMenu, toggle } = openMenu();
  const row = getMenu()
    .querySelectorAll("button")
    .find(({ textContent }) => textContent === "Block Company");
  row.click();
  assert.equal(getMenu(), null);
  assert.ok(toggle("company").hasAttribute("data-hns-blocked-attribute"));
  assert.equal(FakeElement.focused, toggle("company"));
});

test("a valid keyword is blocked, even one with quotes in it", () => {
  const { openMenu, blockedKeywords } = setUp();
  const { input, getMenu, toggle } = openMenu();
  input.value = "half";
  input.dispatch("keydown", { key: "Enter", isComposing: true });
  assert.deepEqual(blockedKeywords, []);

  pressEnter(input, ' "C++" ');
  assert.deepEqual(blockedKeywords, ['"C++"']);
  assert.equal(getMenu(), null);
  assert.equal(FakeElement.focused, toggle("keyword"));
});

test("an invalid regex shows an error until the text changes", () => {
  const { openMenu, blockedKeywords } = setUp();
  const { input, getMenu } = openMenu();
  const error = getMenu().querySelector(".hns-menu-error");

  pressEnter(input, "/(/");
  assert.deepEqual(blockedKeywords, []);
  assert.ok(getMenu());
  assert.match(error.textContent, /\S/);
  assert.equal(input.getAttribute("aria-invalid"), "true");
  assert.equal(input.getAttribute("aria-describedby"), error.id);

  input.dispatch("input");
  assert.equal(error.textContent, "");
  assert.equal(input.hasAttribute("aria-invalid"), false);

  pressEnter(input, "/ok/i");
  assert.deepEqual(blockedKeywords, ["/ok/i"]);
});

test("a hidden job's own controls are inert only under the veil", () => {
  const { addCard, document, observers } = setUp();
  const { card, title, dismiss, hns, toggle } = addCard();
  dismiss.setAttribute("inert", ""); // LinkedIn's own, not ours to remove

  toggle("company").click();
  assert.ok(title.hasAttribute("inert"));
  assert.equal(hns.element.hasAttribute("inert"), false);

  // LinkedIn renders another child
  const added = new FakeElement("a");
  card.append(added);
  observers.find(({ target }) => target === card).callback();
  assert.ok(added.hasAttribute("inert"));

  // "Hide blocking symbols" shows the card again
  document.documentElement.setAttribute("data-hns-hide-symbols", "true");
  hns.updateVeil();
  assert.equal(title.hasAttribute("inert"), false);
  document.documentElement.setAttribute("data-hns-hide-symbols", "false");
  hns.updateVeil();
  assert.ok(title.hasAttribute("inert"));

  toggle("company").click();
  assert.equal(title.hasAttribute("inert"), false);
  assert.ok(dismiss.hasAttribute("inert"));
  assert.ok(observers.every(({ target }) => !target));
});

test("a card that is itself a link leaves the tab order while hidden", () => {
  const { addCard } = setUp();
  for (const tabIndex of [null, "0"]) {
    const { card, toggle } = addCard({ tagName: "a" });
    if (tabIndex) card.setAttribute("tabindex", tabIndex);
    toggle("job").click();
    assert.equal(card.getAttribute("tabindex"), "-1");
    assert.equal(card.hasAttribute("inert"), false);
    toggle("job").click();
    assert.equal(card.getAttribute("tabindex"), tabIndex);
  }
});

test("remove() leaves nothing on the card", () => {
  const { openMenu, document } = setUp();
  const { card, title, hns, toggle } = openMenu();
  toggle("company").click();
  hns.remove();
  assert.equal(title.hasAttribute("inert"), false);
  assert.equal(card.querySelector(".hns-container"), null);
  assert.equal(document.listeners.pointerdown.length, 0);
});

// ---------- content.css ----------

const css = readExtensionFile("content/content.css");
const rule = (selector) => {
  const start = css.indexOf(`\n${selector} {`);
  assert.notEqual(start, -1, `no rule for ${selector}`);
  return css.slice(start, css.indexOf("}", start));
};
const toRgba = (color) => {
  if (color.startsWith("#"))
    return [...color.slice(1).matchAll(/../g)]
      .map(([hex]) => parseInt(hex, 16))
      .concat(1);
  return color.match(/[\d.]+/g).map(Number);
};
const over = ([r, g, b, a], below) =>
  [r, g, b].map((value, i) => value * a + below[i] * (1 - a)).concat(1);
const luminance = (color) =>
  color
    .slice(0, 3)
    .map((value) => value / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (text, background) => {
  const [light, dark] = [luminance(over(text, background)), luminance(background)]
    .sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
};

test("card text reaches 4.5:1 in both themes", () => {
  for (const theme of [
    ".hns-container",
    'html[data-hns-theme="dark"] .hns-container',
  ]) {
    const token = (name) =>
      toRgba(rule(theme).match(new RegExp(`--hns-${name}: ([^!;]+)`))[1].trim());
    const page = token("bg");
    const check = (name, background) => {
      const ratio = contrast(token(name), background);
      assert.ok(ratio >= 4.5, `${theme} ${name}: ${ratio.toFixed(2)}`);
    };
    for (const tag of ["company", "keyword", "job", "promoted", "language"])
      check(`tag-${tag}-fg`, over(token(`tag-${tag}-bg`), page));
    check("ink-tertiary", token("surface"));
    check("danger-ink", page);
  }
  assert.doesNotMatch(
    rule(".hns-container .hns-block-attribute-toggle-attribute"),
    /opacity/,
  );
});

test("summary chips and highlights for requirements are readable", () => {
  const chip = (level) =>
    `.hns-experience .hns-experience-chip[data-hns-level="${level}"]`;
  for (const selector of [
    chip("required"),
    chip("preferred"),
    chip("warning"),
    "::highlight(hns-years-required)",
    "::highlight(hns-years-preferred)",
  ]) {
    const [, background] = rule(selector).match(/background-color: (#\w+)/);
    const [, color] = rule(selector).match(/\scolor: (#\w+)/);
    assert.ok(contrast(toRgba(color), toRgba(background)) >= 4.5, selector);
  }
});
