import { changeBlocked } from "../../modules/storage.js";

const getStorageKey = (jobBoardId, attributeId) =>
  `${jobBoardId}.${attributeId}.blocked`;

const getValues = async (key) => {
  const { [key]: values } = await chrome.storage.local.get(key);
  return Array.isArray(values) ? values : [];
};

// Resolves to false when the value was blocked already
const blockValue = (jobBoardId, attributeId, value) =>
  changeBlocked(getStorageKey(jobBoardId, attributeId), { add: [value] });

// Cards treat spellings that differ in spaces or capitals as the same company,
// so unblocking one removes them all. Same as AttributeBlocker.normalize in
// content/classes/attribute-blocker.js. Keywords are only themselves.
const normalize = (value) =>
  value.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
const unblockValue = async (jobBoardId, attributeId, value) => {
  const isSame =
    attributeId === "keyword"
      ? (blockedValue) => blockedValue === value
      : (blockedValue) => normalize(blockedValue) === normalize(value);
  const key = getStorageKey(jobBoardId, attributeId);
  await changeBlocked(key, { remove: (await getValues(key)).filter(isSame) });
};

const countValues = (jobBoardId, suffix, storage) =>
  Object.entries(storage ?? {}).reduce(
    (count, [key, values]) =>
      key.startsWith(`${jobBoardId}.`) &&
      key.endsWith(suffix) &&
      Array.isArray(values)
        ? count + values.length
        : count,
    0,
  );

const countBlocked = (jobBoardId, storage) =>
  countValues(jobBoardId, ".blocked", storage);

// "Unhide all" writes lastCleared; before that existed it filled the backups
const countUndoable = (jobBoardId, storage) =>
  countValues(jobBoardId, ".blocked", storage.lastCleared?.values) ||
  countValues(jobBoardId, ".blocked.backup", storage);

const matchesFilter = (value, filter) =>
  value.toLowerCase().includes(filter.trim().toLowerCase());

export {
  blockValue,
  countBlocked,
  countUndoable,
  matchesFilter,
  unblockValue,
};
