import { ensureContentScripts, install } from "../modules/install.js";
import { addMessageListener } from "../modules/messaging.js";
import {
  forgetStaleTab,
  reloadStaleTab,
  rememberStaleTabs,
  updateBadge,
  updateBadges,
} from "../modules/tabs.js";
import { getJobBoardByUrl } from "../modules/job-boards.js";
import {
  changeBlocked,
  syncLocalStorage,
  syncPendingChanges,
  syncSyncStorage,
} from "../modules/storage.js";
import { handlePermissionsChange } from "../modules/permissions.js";
import { syncToDevServer, trackDevSyncChanges } from "../modules/dev-sync.js";

addMessageListener("refresh popup", ({ message, sender }) => {
  updateBadge(sender.tab, { tabStatus: message.data });
});
addMessageListener("get job board", ({ message, sender, sendResponse }) => {
  sendResponse(getJobBoardByUrl(message.data.url));
  // Only a working content script can ask
  if (sender.tab) forgetStaleTab(sender.tab.id);
});

// Content scripts cannot take the lock that keeps a block from being lost while
// another device's changes are merged
addMessageListener("change blocked", ({ message, sendResponse }) => {
  const { key, add, remove } = message.data;
  changeBlocked(key, { add, remove }).then(
    () => sendResponse({ saved: true }),
    (error) => sendResponse({ saved: false, error: error.message }),
  );
  return true;
});

chrome.runtime.onInstalled.addListener(install);
chrome.runtime.onStartup.addListener(ensureContentScripts);
chrome.tabs.onUpdated.addListener(reloadStaleTab);
chrome.tabs.onRemoved.addListener(forgetStaleTab);
chrome.storage.local.onChanged.addListener(updateBadges);
chrome.storage.local.onChanged.addListener(syncSyncStorage);
chrome.storage.local.onChanged.addListener(trackDevSyncChanges);
chrome.storage.sync.onChanged.addListener(syncLocalStorage);
chrome.permissions.onAdded.addListener(handlePermissionsChange);
chrome.permissions.onAdded.addListener(rememberStaleTabs);
chrome.permissions.onRemoved.addListener(handlePermissionsChange);

// Catch up whenever the service worker starts, so blocks made while the
// sync server was down still reach data/blocked-values.json.
syncToDevServer();
// Likewise for browser sync: changes made just before the browser was closed
syncPendingChanges();
