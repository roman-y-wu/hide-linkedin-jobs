import { settle } from "./index.js";

// Just enough DOM to run the listing and popup scripts: elements, text, simple
// selectors and mutation records. A selector it does not know throws. No layout:
// innerText is the text of each element with own text on its own line.
//   createPage() starts an empty page and sets the page export:
//   page.html, await page.paint(), page.MutationObserver, page.frames
//   h("li", { class: "card" }, "text", h("a")) makes an element

const splitList = (selectors) => selectors.split(/,(?![^(]*\))/);
const simpleSelector =
  /^(?:(\*|[a-z][\w-]*)|\.([\w-]+)|#([\w-]+)|\[([\w-]+)(?:([*^]?)=["']?([^"'\]]*)["']?)?\]|:(has|not)\(([^()]*)\))/i;
const matchesCompound = (element, source) => {
  for (let rest = source; rest; ) {
    const match = simpleSelector.exec(rest);
    if (!match) throw new Error(`Selector not supported: ${source}`);
    const [whole, tag, className, id, name, operator, value, pseudo, inner] =
      match;
    rest = rest.slice(whole.length);
    if (tag && tag !== "*" && element.tagName !== tag.toUpperCase())
      return false;
    if (className && !element.classList.contains(className)) return false;
    if (id && element.getAttribute("id") !== id) return false;
    if (name) {
      const actual = element.getAttribute(name);
      if (actual === null) return false;
      if (value === undefined) continue;
      if (operator === "*" && !actual.includes(value)) return false;
      if (operator === "^" && !actual.startsWith(value)) return false;
      if (!operator && actual !== value) return false;
    }
    if (pseudo === "has" && !element.querySelector(inner)) return false;
    if (pseudo === "not" && element.matches(inner)) return false;
  }
  return true;
};
const matchesParts = (element, parts) => {
  const rest = [...parts];
  if (!matchesCompound(element, rest.pop())) return false;
  if (!rest.length) return true;
  const isChild = rest.at(-1) === ">";
  if (isChild) rest.pop();
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (matchesParts(node, rest)) return true;
    if (isChild) return false;
  }
  return false;
};

class FakeNode {
  parentElement = null;
  get isConnected() {
    let node = this;
    while (node.parentElement) node = node.parentElement;
    return node === page.html;
  }
  remove() {
    const parent = this.parentElement;
    if (!parent) return;
    parent.childNodes = parent.childNodes.filter((node) => node !== this);
    this.parentElement = null;
    page.record(parent, { removedNodes: [this] });
  }
}
class FakeText extends FakeNode {
  nodeType = 3;
  constructor(text) {
    super();
    this.textContent = text;
  }
  setText(text) {
    this.textContent = text;
    page.record(this);
  }
}
class FakeElement extends FakeNode {
  nodeType = 1;
  childNodes = [];
  attributes = new Map();
  listeners = {};
  rect = { left: 0, top: 0, width: 400, height: 100 };
  style = {
    values: {},
    setProperty: (name, value) => (this.style.values[name] = value),
    removeProperty: (name) => delete this.style.values[name],
  };
  classList = {
    list: () => (this.getAttribute("class") ?? "").split(/\s+/).filter(Boolean),
    contains: (name) => this.classList.list().includes(name),
    add: (name) => this.classList.toggle(name, true),
    toggle: (name, force = !this.classList.contains(name)) => {
      const others = this.classList.list().filter((other) => other !== name);
      this.setAttribute("class", [...others, ...(force ? [name] : [])].join(" "));
    },
  };
  constructor(tagName, attributes = {}, ...children) {
    super();
    this.tagName = tagName.toUpperCase();
    for (const [name, value] of Object.entries(attributes))
      this.setAttribute(name, value);
    this.append(...children);
  }
  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1);
  }
  get firstElementChild() {
    return this.children[0];
  }
  get textContent() {
    return this.childNodes.map((node) => node.textContent).join("");
  }
  set textContent(text) {
    [...this.childNodes].forEach((node) => node.remove());
    if (text) this.append(String(text));
  }
  get innerText() {
    return this.childNodes
      .map((node) => (node.nodeType === 3 ? node.textContent : node.innerText))
      .filter(Boolean)
      .join("\n");
  }
  set innerHTML(html) {
    let parent = this;
    for (const [, close, tag, attributes, isEmpty, text] of html.matchAll(
      /<(\/?)([\w-]+)([^>]*?)(\/?)>|([^<]+)/g,
    )) {
      if (text !== undefined) {
        if (text.trim()) parent.append(text.trim());
      } else if (close) parent = parent.parentElement;
      else {
        const child = new FakeElement(tag);
        for (const [, name, value = ""] of attributes.matchAll(
          /([\w-]+)(?:="([^"]*)")?/g,
        ))
          child.setAttribute(name, value);
        parent.append(child);
        if (!isEmpty) parent = child;
      }
    }
  }
  cloneNode() {
    return new FakeElement(
      this.tagName,
      Object.fromEntries(this.attributes),
      ...this.childNodes.map((node) =>
        node.nodeType === 3 ? node.textContent : node.cloneNode(),
      ),
    );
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
  toggleAttribute(name, force) {
    if (force) this.setAttribute(name, "");
    else this.removeAttribute(name);
  }
  insert(index, nodes) {
    nodes = nodes.map((node) =>
      typeof node === "string" ? new FakeText(node) : node,
    );
    for (const node of nodes) {
      node.remove();
      node.parentElement = this;
    }
    this.childNodes.splice(index, 0, ...nodes);
    page?.record(this, { addedNodes: nodes });
  }
  append(...nodes) {
    this.insert(this.childNodes.length, nodes);
  }
  prepend(...nodes) {
    this.insert(0, nodes);
  }
  insertAdjacentElement(position, element) {
    if (position === "afterbegin") return this.prepend(element);
    if (position === "beforeend") return this.append(element);
    const { parentElement } = this;
    const index = parentElement.childNodes.indexOf(this);
    parentElement.insert(position === "afterend" ? index + 1 : index, [element]);
  }
  contains(node) {
    for (; node; node = node.parentElement) if (node === this) return true;
    return false;
  }
  matches(selectors) {
    return splitList(selectors).some((selector) =>
      matchesParts(this, selector.trim().split(/\s+(?![^(]*\))/)),
    );
  }
  closest(selector) {
    for (let node = this; node; node = node.parentElement)
      if (node.matches(selector)) return node;
    return null;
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
  removeEventListener() {}
  dispatchEvent(event) {
    this.listeners[event.type]?.forEach((listener) => listener(event));
  }
  click() {
    if (this.disabled) return;
    const event = {
      target: this,
      detail: 1,
      composedPath: () => [],
      preventDefault() {},
      stopPropagation() {},
    };
    page.clickListeners.forEach((listener) => listener(event));
    for (let node = this; node; node = node.parentElement)
      node.listeners.click?.forEach((listener) => listener(event));
  }
  focus() {}
  getAnimations() {
    return [];
  }
  getClientRects() {
    return [this.rect];
  }
  getBoundingClientRect() {
    const { left, top, width, height } = this.rect;
    return { ...this.rect, right: left + width, bottom: top + height };
  }
}
const h = (tag, attributes, ...children) =>
  new FakeElement(tag, attributes, ...children);

let page;
const createPage = () => {
  const observers = new Set();
  page = {
    clickListeners: [],
    frames: [],
    html: undefined,
    record(target, { addedNodes = [], removedNodes = [] } = {}) {
      for (const observer of observers)
        if (observer.root?.contains(target))
          observer.records.push({ target, addedNodes, removedNodes });
    },
    MutationObserver: class {
      records = [];
      constructor(callback) {
        this.callback = callback;
      }
      observe(root, { childList }) {
        if (childList) this.root = root;
        observers.add(this);
      }
      disconnect() {
        this.records = [];
        observers.delete(this);
      }
    },
    // What a browser does before it paints: mutation callbacks, then frames
    async paint() {
      const deliver = () => {
        for (const observer of observers) {
          const { records } = observer;
          observer.records = [];
          if (records.length) observer.callback(records);
        }
      };
      deliver();
      // A frame can request another one, for the next paint
      page.frames.splice(0).forEach((callback) => callback());
      deliver();
      page.frames.splice(0).forEach((callback) => callback());
      await settle();
    },
  };
  page.html = h("html", {}, h("body", {}, h("main")));
  return page;
};

export { FakeElement, createPage, h, page };
