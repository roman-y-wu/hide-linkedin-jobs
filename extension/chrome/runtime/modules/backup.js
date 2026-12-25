import { download, upload } from "./files.js";
import { jobBoards } from "./job-boards.js";
import { initializeStorage, LOCAL_ONLY_KEYS } from "./storage.js";

const backup = async function () {
  const data = await chrome.storage.local.get();
  for (const key of [...LOCAL_ONLY_KEYS, "syncError", "syncId"])
    delete data[key];
  const jsonStorage = JSON.stringify(data, null, 2);
  const encodedJsonStorage = new TextEncoder().encode(jsonStorage);
  const base64Storage = btoa(
    encodedJsonStorage.reduce(function (data, byte) {
      return data + String.fromCodePoint(byte);
    }, ""),
  );
  const dataUri = `data:application/json;base64,${base64Storage}`;
  const fileName = `hide-linkedin-jobs-backup-${Date.now()}.json`;

  download(dataUri, fileName);
};

// The current keys and those of backups from before 10.0
const isBlockedKey = (key) =>
  jobBoards.some(
    ({ id, attributes }) =>
      attributes.some(({ storageKey }) => storageKey === key) ||
      (key.startsWith(`JobAttributeManager.${id}.`) &&
        key.endsWith(".blockedJobAttributeValues")),
  );

// Returns why data can't be restored, or "" if it can. Restoring anything else
// than a backup would empty every blocked list.
const validateBackup = (data) => {
  const entries =
    data && typeof data === "object" && !Array.isArray(data)
      ? Object.entries(data)
      : [];
  if (!entries.some(([key]) => isBlockedKey(key)))
    return "This file is not a Hide LinkedIn Jobs backup.";
  const isDamaged = entries.some(
    ([key, value]) =>
      isBlockedKey(key.replace(/\.backup$/, "")) &&
      !(
        Array.isArray(value) && value.every((item) => typeof item === "string")
      ),
  );
  return isDamaged ? "This backup is damaged: a blocked list is invalid." : "";
};

// Returns true if restored, false if it failed, null if no file was chosen.
// onError receives a message to show.
const restore = async function (onError = () => {}) {
  try {
    const fileList = await upload();
    if (!fileList?.length) return null;
    const fileText = await fileList[0].text();
    let data;
    try {
      data = JSON.parse(fileText);
    } catch {}
    const error = validateBackup(data);
    if (error) {
      onError(error);
      return false;
    }
    await initializeStorage(data, { replace: true });
    return true;
  } catch (error) {
    console.log(error);
    onError("The backup could not be restored.");
    return false;
  }
};

export { backup, restore, validateBackup };
