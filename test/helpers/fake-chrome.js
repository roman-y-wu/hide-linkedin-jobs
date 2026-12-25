// A fake of the chrome.* APIs this extension uses. See index.js for how to use it.
import fs from "node:fs";
import path from "node:path";

const EXTENSION_ORIGIN = "chrome-extension://test";
const readManifest = () =>
  JSON.parse(
    fs.readFileSync(
      path.join(
        import.meta.dirname,
        "../../extension/chrome/manifest.json",
      ),
      "utf8",
    ),
  );

const createEvent = () => {
  const listeners = new Set();
  return {
    addListener: (listener) => listeners.add(listener),
    removeListener: (listener) => listeners.delete(listener),
    hasListener: (listener) => listeners.has(listener),
    emit: (...args) => [...listeners].map((listener) => listener(...args)),
  };
};

// Chrome stores JSON and returns object keys in alphabetical order
const sortKeys = (value) => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
};
const clone = (value) => sortKeys(JSON.parse(JSON.stringify(value)));
const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// https://developer.chrome.com/docs/extensions/reference/api/storage
const SYNC_QUOTA = {
  QUOTA_BYTES: 102_400,
  QUOTA_BYTES_PER_ITEM: 8_192,
  MAX_ITEMS: 512,
  MAX_WRITE_OPERATIONS_PER_MINUTE: 120,
  MAX_WRITE_OPERATIONS_PER_HOUR: 1_800,
};
const LOCAL_QUOTA = { QUOTA_BYTES: 10_485_760 };

const itemBytes = ([key, value]) =>
  Buffer.byteLength(key) + Buffer.byteLength(JSON.stringify(value));
const totalBytes = (data) =>
  Object.entries(data).reduce((sum, item) => sum + itemBytes(item), 0);

const createArea = (areaName, initial, quota, onAnyChanged) => {
  const onChanged = createEvent();
  const writes = [];
  let data = clone(initial);
  let nextError;

  const checkQuota = (next, changed) => {
    if (changed.some((item) => itemBytes(item) > quota.QUOTA_BYTES_PER_ITEM))
      throw new Error("QUOTA_BYTES_PER_ITEM quota exceeded");
    if (Object.keys(next).length > quota.MAX_ITEMS)
      throw new Error("MAX_ITEMS quota exceeded");
    if (totalBytes(next) > quota.QUOTA_BYTES)
      throw new Error("QUOTA_BYTES quota exceeded");
  };
  const countWrite = () => {
    const now = Date.now();
    for (const [name, duration] of [
      ["MAX_WRITE_OPERATIONS_PER_MINUTE", 60_000],
      ["MAX_WRITE_OPERATIONS_PER_HOUR", 3_600_000],
    ])
      if (writes.filter((time) => now - time < duration).length >= quota[name])
        throw new Error(`This request exceeds the ${name} quota.`);
    writes.push(now);
  };
  const startWrite = () => {
    countWrite();
    if (!nextError) return;
    const error = nextError;
    nextError = undefined;
    throw error;
  };

  // Like Chrome: unchanged keys are not reported, and nothing changed, no event
  const commit = (next) => {
    const changes = {};
    for (const key of new Set([...Object.keys(data), ...Object.keys(next)])) {
      if (isSame(data[key], next[key])) continue;
      changes[key] = {};
      if (Object.hasOwn(data, key)) changes[key].oldValue = data[key];
      if (Object.hasOwn(next, key)) changes[key].newValue = next[key];
    }
    data = sortKeys(next);
    if (!Object.keys(changes).length) return;
    const event = clone(changes);
    queueMicrotask(() => {
      onChanged.emit(event);
      onAnyChanged.emit(event, areaName);
    });
  };

  return {
    ...quota,
    onChanged,

    // keys: nothing for everything, a key, a list of keys, or { key: default }
    async get(keys) {
      if (keys === undefined || keys === null) return clone(data);
      const defaults =
        typeof keys === "object" && !Array.isArray(keys) ? keys : {};
      const names =
        typeof keys === "string"
          ? [keys]
          : Array.isArray(keys)
            ? keys
            : Object.keys(keys);
      const stored = names.filter((name) => Object.hasOwn(data, name));
      return clone({
        ...defaults,
        ...Object.fromEntries(stored.map((name) => [name, data[name]])),
      });
    },
    async set(items) {
      startWrite();
      const added = clone(items);
      const next = { ...data, ...added };
      checkQuota(next, Object.entries(added));
      commit(next);
    },
    async remove(keys) {
      startWrite();
      const next = { ...data };
      for (const key of [keys].flat()) delete next[key];
      commit(next);
    },
    async clear() {
      startWrite();
      commit({});
    },
    async getBytesInUse(keys) {
      return totalBytes(await this.get(keys));
    },

    // Only in tests
    dump: () => clone(data),
    failNext: (message) => (nextError = new Error(message)),
  };
};

// Options, all optional:
//   local, sync, session   what the storage areas start with
//   manifest               default: the real one
//   tabs                   [{ id, url, active }] for tabs.query
//   onMessage(message)     the reply to chrome.runtime.sendMessage
//   onTabMessage(tabId, message)  the reply to chrome.tabs.sendMessage; without
//                          it that rejects, like a tab with no content script
//   permissions            whether host permissions are granted (default true)
//   detectLanguage(text)   result of chrome.i18n.detectLanguage
const fakeChrome = ({
  local = {},
  sync = {},
  session = {},
  manifest = readManifest(),
  tabs = [],
  onMessage = () => {},
  onTabMessage,
  permissions = true,
  detectLanguage = () => ({ isReliable: false, languages: [] }),
} = {}) => {
  const calls = [];
  const record =
    (api, getResult = () => {}) =>
    async (...args) => {
      calls.push({ api, args });
      return getResult(...args);
    };

  const onAnyChanged = createEvent();
  let contentScripts = [];
  const withIds = (ids) =>
    contentScripts.filter(({ id }) => !ids || ids.includes(id));

  // "https://*.linkedin.com/jobs/*" also covers linkedin.com itself
  const matchesUrl = (pattern, url) => {
    const [, host, pathname] = pattern.match(/^https:\/\/([^/]+)(\/.*)$/);
    const { protocol, hostname, pathname: tabPath, search } = new URL(url);
    const domain = host.replace(/^\*\./, "");
    return (
      protocol === "https:" &&
      (hostname === domain ||
        (host !== domain && hostname.endsWith(`.${domain}`))) &&
      new RegExp(
        `^${pathname
          .split("*")
          .map((part) => part.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
          .join(".*")}$`,
      ).test(tabPath + search)
    );
  };

  return {
    calls,
    runtime: {
      id: "test",
      OnInstalledReason: { INSTALL: "install", UPDATE: "update" },
      onInstalled: createEvent(),
      onStartup: createEvent(),
      onMessage: createEvent(),
      getManifest: () => clone(manifest),
      getURL: (file) => `${EXTENSION_ORIGIN}/${file.replace(/^\//, "")}`,
      sendMessage: record("runtime.sendMessage", onMessage),
    },
    storage: {
      onChanged: onAnyChanged,
      local: createArea("local", local, LOCAL_QUOTA, onAnyChanged),
      sync: createArea("sync", sync, SYNC_QUOTA, onAnyChanged),
      session: createArea("session", session, LOCAL_QUOTA, onAnyChanged),
    },
    tabs: {
      onUpdated: createEvent(),
      onRemoved: createEvent(),
      query: record("tabs.query", ({ url, active } = {}) =>
        tabs.filter(
          (tab) =>
            (active === undefined || Boolean(tab.active) === active) &&
            (!url || [url].flat().some((item) => matchesUrl(item, tab.url))),
        ),
      ),
      sendMessage: record("tabs.sendMessage", (tabId, message) => {
        if (onTabMessage) return onTabMessage(tabId, message);
        throw new Error(
          "Could not establish connection. Receiving end does not exist.",
        );
      }),
      create: record("tabs.create"),
      reload: record("tabs.reload"),
      update: record("tabs.update"),
    },
    scripting: {
      getRegisteredContentScripts: record(
        "scripting.getRegisteredContentScripts",
        ({ ids } = {}) => clone(withIds(ids)),
      ),
      registerContentScripts: record(
        "scripting.registerContentScripts",
        (scripts) => {
          for (const { id } of scripts)
            if (withIds([id]).length)
              throw new Error(`Duplicate script ID '${id}'`);
          contentScripts.push(...clone(scripts));
        },
      ),
      unregisterContentScripts: record(
        "scripting.unregisterContentScripts",
        ({ ids } = {}) => {
          for (const id of ids ?? [])
            if (!withIds([id]).length)
              throw new Error(`Nonexistent script ID '${id}'`);
          const removed = withIds(ids);
          contentScripts = contentScripts.filter(
            (script) => !removed.includes(script),
          );
        },
      ),
    },
    action: {
      setTitle: record("action.setTitle"),
      setBadgeText: record("action.setBadgeText"),
      setBadgeBackgroundColor: record("action.setBadgeBackgroundColor"),
    },
    permissions: {
      onAdded: createEvent(),
      onRemoved: createEvent(),
      contains: record("permissions.contains", () => permissions),
      request: record("permissions.request", () => permissions),
    },
    i18n: {
      detectLanguage: record("i18n.detectLanguage", detectLanguage),
      getUILanguage: () => "en",
    },
  };
};

export { EXTENSION_ORIGIN, fakeChrome };
