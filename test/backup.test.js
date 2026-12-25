import assert from "node:assert/strict";
import test from "node:test";
import { fakeChrome, loadRuntime } from "./helpers/index.js";

const COMPANY = "linkedIn.company.blocked";
const LEGACY =
  "JobAttributeManager.linkedIn.companyName.blockedJobAttributeValues";

// A document whose file picker returns text, or is cancelled without it
const fakeDocument = (text) => {
  const links = [];
  return {
    links,
    body: { append() {} },
    createElement(tagName) {
      const listeners = {};
      return {
        style: { setProperty() {} },
        addEventListener: (type, listener) => (listeners[type] = listener),
        remove() {},
        click() {
          if (tagName === "a") return links.push(this);
          if (text !== undefined) this.files = [{ text: async () => text }];
          listeners[text === undefined ? "cancel" : "change"]({});
        },
      };
    },
  };
};

const load = async (t, { local, text }) => {
  const chrome = fakeChrome({ local, sync: local });
  const document = fakeDocument(text);
  globalThis.document = document;
  t.after(() => delete globalThis.document);
  const module = await loadRuntime("modules/backup.js", { chrome });
  return { ...module, ...chrome.storage, document };
};

for (const [name, text] of Object.entries({
  "an unrelated file": '{"name":"some-package","version":"1.0"}',
  "an array": '[{"unrelated":1}]',
  "an empty object": "{}",
  null: "null",
  "a text that is not JSON": "Acme",
  "a list that is not a list": `{"${COMPANY}":true}`,
  "a list with other values": `{"${COMPANY}":["a",1]}`,
  "a damaged backup list": `{"${COMPANY}":["a"],"${COMPANY}.backup":"b"}`,
}))
  test(`restoring ${name} fails and changes nothing`, async (t) => {
    const stored = { [COMPANY]: ["Acme"], hideSymbols: true };
    const { restore, local, sync } = await load(t, { local: stored, text });
    const messages = [];
    assert.equal(await restore((message) => messages.push(message)), false);
    assert.equal(messages.length, 1);
    assert.deepEqual(local.dump(), stored);
    assert.deepEqual(sync.dump(), stored);
  });

test("cancelling the file picker is not a failure", async (t) => {
  const { restore } = await load(t, { local: {} });
  assert.equal(await restore(assert.fail), null);
});

test("a backup can be restored, without this device's own keys", async (t) => {
  const { backup, document } = await load(t, {
    local: {
      [COMPANY]: ["Société"],
      hideSymbols: true,
      lastCleared: { at: 1, values: { [COMPANY]: ["b"] } },
      lastSynced: {},
      syncError: "x",
    },
  });
  await backup();
  const text = Buffer.from(
    document.links[0].href.split(",")[1],
    "base64",
  ).toString();
  assert.deepEqual(JSON.parse(text), {
    [COMPANY]: ["Société"],
    hideSymbols: true,
  });

  const { restore, local, sync } = await load(t, {
    local: { [COMPANY]: ["Old"] },
    text,
  });
  assert.equal(await restore(assert.fail), true);
  assert.deepEqual(local.dump()[COMPANY], ["Société"]);
  assert.deepEqual(sync.dump()[COMPANY], ["Société"]);
  assert.equal(local.dump().hideSymbols, true);
});

test("a backup from before 10.0 can be restored", async (t) => {
  const { restore, local } = await load(t, {
    local: { [COMPANY]: ["Old"] },
    text: JSON.stringify({ [LEGACY]: ["Acme"], [`${LEGACY}.backup`]: [] }),
  });
  assert.equal(await restore(assert.fail), true);
  assert.deepEqual(local.dump()[COMPANY], ["Acme"]);
});
