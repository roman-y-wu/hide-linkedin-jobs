import { debounce, difference } from "./utilities.js";
import { jobBoards } from "./job-boards.js";

// Kept on this device: never synced, cleaned up or backed up.
// lastCleared: null or { at, values: { [storageKey]: [...] } }, for undoing
//   "Unhide all jobs"
// lastSynced: the blocked lists in sync storage when they were last merged into
//   the local ones. What differs from it locally was not pushed yet. Its ids
//   are the sync writes that are merged into it, the newest last.
const LOCAL_ONLY_KEYS = ["lastCleared", "lastSynced"];

const blockedKeys = jobBoards.flatMap((jobBoard) =>
  jobBoard.attributes.map((attribute) => attribute.storageKey),
);
const backupKeys = jobBoards.flatMap((jobBoard) =>
  jobBoard.attributes.map((attribute) => attribute.backupStorageKey),
);
// The backups are each device's own way to undo: another device's backup never
// replaces them
const NOT_SYNCED_KEYS = [
  ...LOCAL_ONLY_KEYS,
  ...backupKeys,
  "syncError",
  "syncId",
  "cleanStorage",
];

let syncId = "";

// One storage task at a time, also between the popup and the service worker
const withLock = (task) => navigator.locks.request("storage-sync", task);

const isLegacyKey = (key) => key.startsWith("JobAttributeManager.");

const getSettings = (storage) => {
  const settings = [
    {
      name: "showReleaseNotesAfterUpdate",
      getInitialValue() {
        return true;
      },
    },
    {
      name: "recentSearchQueryJobBoardId",
      getInitialValue() {
        return "linkedIn";
      },
    },
    {
      name: "removeBlockButtons",
      getInitialValue() {
        return false;
      },
    },
    {
      name: "blockButtonAttribute",
      getInitialValue() {
        // Fork: data from before 10.0 keeps its one-click "block company" button
        const isLegacyStorage = Object.keys(storage).some(isLegacyKey);
        return isLegacyStorage ? "company" : "";
      },
    },
    // Fork-only settings (were JobDisplayManager.linkedIn.* before 10.0)
    {
      name: "hideSymbols",
      getInitialValue() {
        return storage["JobDisplayManager.linkedIn.hideSymbols"] ?? false;
      },
    },
    {
      name: "hideFrenchOnlyJobs",
      getInitialValue() {
        return (
          storage["JobDisplayManager.linkedIn.hideFrenchOnlyJobs"] ?? false
        );
      },
    },
    {
      name: "highlightExperience",
      getInitialValue() {
        return true;
      },
    },
    {
      name: "hideAppliedJobs",
      getInitialValue() {
        return false;
      },
    },
    {
      name: "hideViewedJobs",
      getInitialValue() {
        return false;
      },
    },
    {
      name: "removeHiddenJobs",
      getInitialValue() {
        for (const jobBoardId of ["glassdoor", "indeed", "linkedIn"]) {
          const legacyKey = `JobDisplayManager.${jobBoardId}.removeHiddenJobs`;
          if (Object.hasOwn(storage, legacyKey) && storage[legacyKey])
            return storage[legacyKey];
        }
        return false;
      },
    },
  ];

  const legacyAttributeIdByNewId = {
    company: "companyName",
    job: "job",
    keyword: "keyword",
    promoted: "promotionalStatus",
  };
  const addJobAttributeSettings = (jobBoard) => {
    for (const attribute of jobBoard.attributes) {
      for (const key of [
        { name: "storageKey", suffix: "" },
        { name: "backupStorageKey", suffix: ".backup" },
      ]) {
        settings.push({
          name: attribute[key.name],
          getInitialValue() {
            const legacyKey = `JobAttributeManager.${jobBoard.id}.${legacyAttributeIdByNewId[attribute.id]}.blockedJobAttributeValues${key.suffix}`;
            return (
              (Object.hasOwn(storage, legacyKey) && storage[legacyKey]) || []
            );
          },
        });
      }
    }
  };
  jobBoards.forEach(addJobAttributeSettings);
  return settings;
};

// The values of a stored list, or undefined if it is missing or not a list
const toList = (value) =>
  Array.isArray(value)
    ? [
        ...new Set(value.filter((item) => item && typeof item === "string")),
      ].sort()
    : undefined;

const isListKey = (key) => blockedKeys.includes(key) || backupKeys.includes(key);

const isValidValue = (key, value) => {
  if (isListKey(key)) return Array.isArray(value);
  if (key === "blockButtonAttribute")
    return ["", "company", "job"].includes(value);
  // Fork: only LinkedIn exists, so a stored Glassdoor/Indeed search board
  // (e.g. from an upstream backup) would break the popup's job search
  if (key === "recentSearchQueryJobBoardId")
    return jobBoards.some((jobBoard) => jobBoard.id === value);
  return typeof value === "boolean";
};

const pickBlockedLists = (storage) =>
  Object.fromEntries(
    blockedKeys
      .filter((key) => Array.isArray(storage[key]))
      .map((key) => [key, toList(storage[key])]),
  );

const joinLists = (...lists) =>
  toList(lists.flatMap((list) => toList(list) ?? []));

// Merges storage with what other devices synced. With replace (restoring a
// backup), the blocked lists in storage replace the synced ones instead.
// Nothing old is deleted before its values are stored, so that this can be
// interrupted and run again.
const initializeStorage = (storage, { replace = false } = {}) =>
  withLock(async () => {
    let synced = {};
    // Local storage must still be initialized when sync storage fails
    try {
      synced = deChunkStorage(await chrome.storage.sync.get());
    } catch (error) {
      console.warn("Could not read the synced storage:", error);
    }
    const settings = getSettings(storage);
    // Another device can have synced lists from before 10.0 that never got here
    const syncedSettings =
      !replace && Object.keys(storage).some(isLegacyKey)
        ? getSettings(synced)
        : [];
    const initializedStorage = {};
    settings.forEach(({ name, getInitialValue }, index) => {
      initializedStorage[name] = isListKey(name)
        ? joinLists(
            storage[name],
            getInitialValue(),
            syncedSettings[index]?.getInitialValue(),
          )
        : ([storage[name], getInitialValue()].find((value) =>
            isValidValue(name, value),
          ) ?? false);
    });

    const stored = await chrome.storage.local.get(LOCAL_ONLY_KEYS);
    const getLastSynced = () => {
      const syncedLists = pickBlockedLists(synced);
      if (replace) return { ...syncedLists, ids: stored.lastSynced?.ids };
      // Versions before lastSynced stopped syncing after an error, so what is
      // only in sync storage was unblocked here
      const lastSynced =
        storage.lastSynced ?? (storage.syncError ? syncedLists : {});
      // Read together with the lists in storage, unlike the one stored now. A
      // list that was missing or damaged was not emptied by the user.
      return Object.fromEntries(
        Object.entries(lastSynced).filter(
          ([key]) => key === "ids" || Array.isArray(storage[key]),
        ),
      );
    };
    await chrome.storage.local.set({
      ...initializedStorage,
      lastCleared: stored.lastCleared ?? null,
      lastSynced: getLastSynced(),
    });

    const names = settings.map((setting) => setting.name);
    await cleanLocalStorage(names);
    const isPushed = await reconcile({ pushSettings: true });
    await cleanSyncStorage(names);
    // The old keys may have taken the space
    if (!isPushed) await reconcile({ pushSettings: true });
  });

const chunkStorage = (() => {
  // Chrome allows 8192 bytes per item: the key and the JSON of its value
  const MAX_CHUNK_BYTES = 7500;
  const encoder = new TextEncoder();
  const getBytes = (value) => encoder.encode(JSON.stringify(value)).length;
  const chunk = (key, array) => {
    const emptyBytes = getBytes(`${key}_000`);
    const chunks = [[]];
    let bytes = emptyBytes;
    for (const value of array) {
      const valueBytes = getBytes(value) + 1;
      if (bytes + valueBytes > MAX_CHUNK_BYTES && chunks.at(-1).length) {
        chunks.push([]);
        bytes = emptyBytes;
      }
      chunks.at(-1).push(value);
      bytes += valueBytes;
    }
    return chunks;
  };
  return (storage) => {
    const chunkedStorage = {};
    for (const [key, value] of Object.entries(storage)) {
      if (Array.isArray(value)) {
        chunk(key, value).forEach((values, i) => {
          chunkedStorage[`${key}${!i ? "" : `_${i}`}`] = values;
        });
      } else {
        chunkedStorage[key] = value;
      }
    }
    return chunkedStorage;
  };
})();

const isChunkKey = (key) => /_\d+$/.test(key);
const getBaseKey = (key) => key.replace(/_\d+$/, "");

const deChunkStorage = (storage) => {
  const deChunkedStorage = {};
  for (const [key, value] of Object.entries(storage)) {
    if (Array.isArray(value)) {
      const baseKey = getBaseKey(key);
      deChunkedStorage[baseKey] = [
        ...(deChunkedStorage[baseKey] ?? []),
        ...value,
      ];
    } else {
      deChunkedStorage[key] = value;
    }
  }
  return deChunkedStorage;
};

const getSetKeys = (changes) =>
  Object.keys(changes).filter((key) => Object.hasOwn(changes[key], "newValue"));

// Every write to sync storage replaces syncId with { id, history, checksums }:
// history has the ids of the writes that were merged into it, and checksums
// what each blocked list held. Chrome syncs each key on its own, so a list next
// to a syncId can be from another write. Older versions write only an id.
const HISTORY_LENGTH = 200;
const getWrite = (syncId) =>
  typeof syncId === "object" && syncId ? syncId : { id: syncId };

const getChecksums = (syncStorage) => {
  const synced = deChunkStorage(syncStorage);
  return Object.fromEntries(
    blockedKeys.map((key) => {
      let checksum = 0;
      for (const character of JSON.stringify(toList(synced[key]) ?? []))
        checksum = (checksum * 31 + character.codePointAt(0)) | 0;
      return [key, checksum];
    }),
  );
};

const isOwnSyncChange = (changes) =>
  Boolean(syncId) && getWrite(changes.syncId?.newValue).id === syncId;

// Deletes the keys of other versions, here and on other devices
const cleanSyncStorage = async (names) => {
  const allowedKeys = [...names, "syncId"];
  const isUnknown = (key) => !allowedKeys.includes(getBaseKey(key));
  try {
    const syncStorage = await chrome.storage.sync.get();
    // Devices on versions before the chunks were matched by their base name
    // delete every key that is not in this list
    const chunkKeys = Object.keys(syncStorage).filter(
      (key) => isChunkKey(key) && !isUnknown(key),
    );
    await chrome.storage.sync
      .set({ cleanStorage: [...allowedKeys, ...chunkKeys] })
      .catch(console.warn);
    await chrome.storage.sync.remove([
      "cleanStorage",
      ...Object.keys(syncStorage).filter(isUnknown),
    ]);
  } catch (error) {
    console.warn("Could not clean the synced storage:", error);
  }
};

const cleanLocalStorage = async (allowedKeys) => {
  const keysToRemove = difference(
    Object.keys(await chrome.storage.local.get()),
    [...allowedKeys, ...LOCAL_ONLY_KEYS, "syncError"],
  );
  await chrome.storage.local.remove(keysToRemove);
};

const isSameList = (listA, listB) =>
  JSON.stringify(toList(listA)) === JSON.stringify(toList(listB));

// Three-way merge: the synced list, plus what was added and minus what was
// removed locally since the last sync. Without a last sync nothing is removed.
const mergeLists = (local, synced, lastSynced = []) => {
  if (!local || !synced) return local ?? synced;
  const added = difference(local, lastSynced);
  const removed = difference(lastSynced, local);
  return toList(difference([...synced, ...added], removed));
};

// Merges the blocked lists in local and sync storage and saves the result in
// both. For other settings, sync storage wins for pulledKeys and local storage
// wins with pushSettings. Returns whether sync storage has everything now. Call
// it with the lock.
const reconcile = async ({ pulledKeys = [], pushSettings = false } = {}) => {
  let syncStorage;
  try {
    syncStorage = await chrome.storage.sync.get();
  } catch (error) {
    console.warn("Could not read the synced storage:", error);
    return false;
  }
  const synced = deChunkStorage(syncStorage);
  const localStorage = await chrome.storage.local.get();
  // Not migrated yet: initializeStorage has to see the old keys first
  if (Object.keys(localStorage).some(isLegacyKey)) return false;

  const localChanges = {};
  for (const key of pulledKeys) {
    if (NOT_SYNCED_KEYS.includes(key) || blockedKeys.includes(key)) continue;
    if (isValidValue(key, synced[key]))
      localChanges[key] = toList(synced[key]) ?? synced[key];
  }

  const toPush = {};
  if (pushSettings) {
    for (const [key, value] of Object.entries(localStorage)) {
      if (NOT_SYNCED_KEYS.includes(key) || blockedKeys.includes(key)) continue;
      toPush[key] = toList(value) ?? value;
    }
    // Undone or never used: the copy that older versions synced only takes space
    for (const key of backupKeys)
      if (synced[key]?.length && !localStorage[key]?.length) toPush[key] = [];
  }

  // A value that is gone from sync storage was unblocked on another device only
  // if that device knew what was merged here last. Otherwise it wrote at the
  // same time as this one, or a write is incomplete: then keep the value, since
  // an unblocked job that comes back is better than a lost block.
  const write = getWrite(synced.syncId);
  const { ids = [] } = localStorage.lastSynced ?? {};
  const checksums = getChecksums(syncStorage);
  const isComplete = Object.entries(write.checksums ?? {}).every(
    ([key, checksum]) => checksums[key] === checksum,
  );
  const hasNewWrite = write.id && write.id !== ids.at(-1);
  const isBasedOnLast =
    !ids.length ||
    (hasNewWrite &&
      isComplete &&
      (!write.history || write.history.includes(ids.at(-1))));

  for (const key of blockedKeys) {
    const lastSynced = toList(localStorage.lastSynced?.[key]);
    const syncedList = toList(synced[key]);
    const merged = mergeLists(
      toList(localStorage[key]),
      syncedList && !isBasedOnLast
        ? joinLists(syncedList, lastSynced)
        : syncedList,
      lastSynced,
    );
    if (!merged) continue;
    if (!isSameList(merged, localStorage[key])) localChanges[key] = merged;
    if (!isSameList(merged, synced[key])) toPush[key] = merged;
  }

  const mergedIds =
    hasNewWrite && isComplete
      ? [
          ...new Set(
            [...ids, ...(write.history ?? []), write.id].toReversed(),
          ),
        ]
          .slice(0, HISTORY_LENGTH)
          .reverse()
      : ids;
  // Together, so that the lists and what they were merged with always match
  const setLastSynced = (storage, ids) =>
    chrome.storage.local.set({
      ...localChanges,
      lastSynced: { ...pickBlockedLists(storage), ids },
    });
  await setLastSynced(synced, mergedIds);
  const writeId = await setSyncStorage(toPush, syncStorage, mergedIds);
  if (writeId === undefined) return false;
  for (const key of Object.keys(localChanges)) delete localChanges[key];
  await setLastSynced(
    { ...synced, ...toPush },
    writeId ? [...mergedIds, writeId] : mergedIds,
  );
  return true;
};

// Returns the id of the write, "" if there was nothing to write, or undefined
// if it failed
const setSyncStorage = async (storage, syncStorage, history) => {
  const chunkedStorage = chunkStorage(storage);
  const leftoverChunks = Object.keys(syncStorage).filter(
    (key) =>
      isChunkKey(key) &&
      Object.hasOwn(storage, getBaseKey(key)) &&
      !Object.hasOwn(chunkedStorage, key),
  );
  // Emptied in the same write as the rest, so that a list is never incomplete
  for (const key of leftoverChunks) chunkedStorage[key] = [];
  const changes = Object.fromEntries(
    Object.entries(chunkedStorage).filter(
      ([key, value]) =>
        JSON.stringify(value) !== JSON.stringify(syncStorage[key]),
    ),
  );
  const hasChanges = Object.keys(changes).length > 0;
  try {
    if (hasChanges) {
      // Short, because every write repeats the history
      syncId = crypto.randomUUID().slice(0, 13);
      const checksums = getChecksums({ ...syncStorage, ...chunkedStorage });
      await chrome.storage.sync.set({
        ...changes,
        syncId: { id: syncId, history, checksums },
      });
    }
  } catch (error) {
    // Other errors, such as too many writes, pass: the next change or start of
    // the service worker tries again
    const isFull = /QUOTA_?BYTES|MAX_?ITEMS/i.test(error.message);
    if (isFull) await chrome.storage.local.set({ syncError: error.message });
    else console.warn("Could not sync:", error);
    return;
  }
  await chrome.storage.local.set({ syncError: "" });
  if (leftoverChunks.length)
    await chrome.storage.sync.remove(leftoverChunks).catch(console.warn);
  return hasChanges ? syncId : "";
};

const pushLocalStorage = debounce(
  () => withLock(() => reconcile({ pushSettings: true })),
  2000,
);

const syncSyncStorage = (changes) => {
  // Filtered before the debounce: an ignored change must not replace a real one
  if (difference(getSetKeys(changes), NOT_SYNCED_KEYS).length)
    pushLocalStorage();
};

// For when the service worker starts: changes made just before the browser was
// closed, or that could not be pushed. Right after an update from a version
// without lastSynced, initializeStorage has to go first.
const syncPendingChanges = () =>
  withLock(async () => {
    const { lastSynced } = await chrome.storage.local.get("lastSynced");
    if (lastSynced) await reconcile();
  });

const syncLocalStorage = async (changes) => {
  if (isOwnSyncChange(changes)) return;
  const setKeys = getSetKeys(changes);
  if (!setKeys.length) {
    const syncCleared = !Object.keys(await chrome.storage.sync.get()).length;
    if (syncCleared)
      await withLock(() => reconcile({ pushSettings: true }));
    return;
  }

  return withLock(async () => {
    if (setKeys.includes("cleanStorage"))
      await cleanLocalStorage([
        ...changes.cleanStorage.newValue,
        // The other device may have an older version, with fewer settings
        ...getSettings({}).map((setting) => setting.name),
      ]);
    if (!difference(setKeys, NOT_SYNCED_KEYS).length) return;
    await reconcile({ pulledKeys: [...new Set(setKeys.map(getBaseKey))] });
  });
};

const { getBlockedValues, getBackupValues } = (() => {
  const getValues = async (filter, storage) => {
    storage = storage || (await chrome.storage.local.get());
    return Object.fromEntries(Object.entries(storage).filter(filter));
  };

  const isForJobBoardId = (key, jobBoardId) => key.includes(jobBoardId);

  const getBackupValues = (jobBoardId, storage) =>
    getValues(
      ([key]) =>
        isForJobBoardId(key, jobBoardId) && key.endsWith("blocked.backup"),
      storage,
    );

  const getBlockedValues = (jobBoardId, storage) =>
    getValues(
      ([key]) => isForJobBoardId(key, jobBoardId) && key.endsWith("blocked"),
      storage,
    );

  return { getBackupValues, getBlockedValues };
})();

// Blocks and unblocks values, for the popup and the content scripts. With the
// lock, so that a list that is being merged is not overwritten with an older
// one. Returns whether the list changed.
const changeBlocked = (key, { add = [], remove = [] }) =>
  withLock(async () => {
    if (!blockedKeys.includes(key)) throw new Error(`Unknown list: ${key}`);
    const values = toList((await chrome.storage.local.get(key))[key]) ?? [];
    const changed = difference(joinLists(values, add), remove);
    if (isSameList(values, changed)) return false;
    await chrome.storage.local.set({ [key]: changed });
    return true;
  });

// Unhides everything on the job board. Returns how many values were cleared.
// What an earlier clear left to undo is kept: undoing brings back all of it.
const clearBlocked = (jobBoardId) =>
  withLock(async () => {
    const values = Object.fromEntries(
      Object.entries(await getBlockedValues(jobBoardId))
        .map(([key, value]) => [key, toList(value) ?? []])
        .filter(([, list]) => list.length),
    );
    const count = Object.values(values).flat().length;
    if (!count) return 0;
    const { lastCleared } = await chrome.storage.local.get("lastCleared");
    const backups = await getBackupValues(jobBoardId);
    const undoable = { ...lastCleared?.values };
    const keep = (key, list) =>
      (undoable[key] = joinLists(undoable[key], list));
    for (const [key, list] of Object.entries(values)) keep(key, list);
    for (const [key, list] of Object.entries(backups))
      if (toList(list)?.length) keep(key.replace(/\.backup$/, ""), list);
    await chrome.storage.local.set({
      ...Object.fromEntries(
        [...Object.keys(values), ...Object.keys(backups)].map((key) => [
          key,
          [],
        ]),
      ),
      lastCleared: { at: Date.now(), values: undoable },
    });
    return count;
  });

// Adds what was cleared last to the current lists. Returns whether there was
// anything to undo. Versions before lastCleared kept it in the backup lists.
const undoClear = (jobBoardId) =>
  withLock(async () => {
    const storage = await chrome.storage.local.get();
    const cleared = await getBlockedValues(
      jobBoardId,
      storage.lastCleared?.values ?? {},
    );
    const backups = await getBackupValues(jobBoardId, storage);
    const hasValues = (lists) =>
      Object.values(lists).some((list) => toList(list)?.length);
    const changes = {};
    const restore = (key, list) =>
      (changes[key] = joinLists(storage[key], list));

    if (hasValues(cleared)) {
      for (const [key, list] of Object.entries(cleared)) restore(key, list);
      changes.lastCleared = null;
    } else if (hasValues(backups)) {
      for (const [key, list] of Object.entries(backups)) {
        restore(key.replace(/\.backup$/, ""), list);
        changes[key] = [];
      }
    } else return false;
    await chrome.storage.local.set(changes);
    return true;
  });

export {
  LOCAL_ONLY_KEYS,
  changeBlocked,
  clearBlocked,
  deChunkStorage,
  getBackupValues,
  getBlockedValues,
  syncLocalStorage,
  syncPendingChanges,
  syncSyncStorage,
  undoClear,
  initializeStorage,
};
